import type {
  ApiConfig,
  AskResponse,
  DocumentInfo,
  DocumentsResponse,
  Source,
  UploadResponse,
} from './types'
import { ASK_TIMEOUT_MS, MAX_QUESTION_LENGTH, UPLOAD_TIMEOUT_MS } from '../lib/limits'

/**
 * All API calls are same-origin, under /api. There is no configurable base URL on
 * purpose: the browser never learns where the backend really lives, no CORS is
 * needed, and the CSP can stay at connect-src 'self'.
 */
export const API_BASE = '/api'

export type ApiErrorKind =
  | 'validation'
  | 'too_large'
  | 'unsupported'
  | 'rate_limited'
  | 'unauthorized'
  | 'not_found'
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'aborted'
  | 'server'
  | 'bad_response'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status?: number
  readonly retryAfterSeconds?: number

  constructor(kind: ApiErrorKind, message: string, status?: number, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }

  /** Whether trying the same request again might work. */
  get retryable(): boolean {
    return ['rate_limited', 'unavailable', 'timeout', 'network', 'server', 'bad_response'].includes(
      this.kind,
    )
  }
}

const MAX_DETAIL_LENGTH = 300

/**
 * Pull a short, human-readable message out of an error body, if the server sent one.
 * Only used for 4xx responses: 5xx details can leak internals and are never shown.
 */
export function extractDetail(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const detail = (body as { detail?: unknown }).detail
  if (typeof detail === 'string') {
    const trimmed = detail.trim()
    if (!trimmed) return undefined
    return trimmed.length > MAX_DETAIL_LENGTH ? `${trimmed.slice(0, MAX_DETAIL_LENGTH)}…` : trimmed
  }
  // FastAPI validation errors: [{ loc, msg, type }, ...]
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: unknown }
    if (typeof first?.msg === 'string') return first.msg.slice(0, MAX_DETAIL_LENGTH)
  }
  return undefined
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds)
  const date = Date.parse(value)
  if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000))
  return undefined
}

/** Map an HTTP error response to an ApiError with a message that is safe to show. */
export function errorFromResponse(status: number, body: unknown, retryAfter: string | null): ApiError {
  const detail = extractDetail(body)
  switch (status) {
    case 400:
    case 422:
      return new ApiError('validation', detail ?? 'That request was not valid. Please check it and try again.', status)
    case 401:
    case 403:
      return new ApiError('unauthorized', 'You are not allowed to do that. Try reloading the page and signing in again.', status)
    case 404:
      return new ApiError('not_found', 'This feature is not available on the server.', status)
    case 413:
      return new ApiError('too_large', detail ?? 'That is too large for the server to accept.', status)
    case 415:
      return new ApiError('unsupported', detail ?? 'That file type is not supported.', status)
    case 429: {
      const seconds = parseRetryAfter(retryAfter)
      // Without Retry-After this is usually the hosting plan's daily request cap
      // (it resets at midnight UTC), so "a moment" would be misleading.
      const wait = seconds
        ? ` Please wait ${seconds} second${seconds === 1 ? '' : 's'} and try again.`
        : ' The assistant has reached its usage limit for now. Please try again later.'
      return new ApiError('rate_limited', `Too many requests.${wait}`, status, seconds)
    }
    case 502:
    case 503:
    case 504:
      return new ApiError('unavailable', 'The assistant is unavailable right now. Please try again in a little while.', status)
    default:
      return new ApiError('server', 'Something went wrong on the server. Please try again.', status)
  }
}

function combineSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; timedOut: () => boolean } {
  const controller = new AbortController()
  let didTimeOut = false
  const timer = setTimeout(() => {
    didTimeOut = true
    controller.abort()
  }, timeoutMs)
  const onAbort = () => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', onAbort, { once: true })
  }
  controller.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      external?.removeEventListener('abort', onAbort)
    },
    { once: true },
  )
  return { signal: controller.signal, timedOut: () => didTimeOut }
}

async function request(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  const { signal, timedOut } = combineSignals(timeoutMs, externalSignal)
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/json', ...init.headers },
    })
  } catch (error) {
    if (timedOut()) throw new ApiError('timeout', 'The assistant took too long to answer. Please try again.')
    if (externalSignal?.aborted) throw new ApiError('aborted', 'Request cancelled.')
    void error
    throw new ApiError('network', 'Could not reach the server. Check your connection and try again.')
  }

  let body: unknown = undefined
  const contentType = response.headers.get('Content-Type') ?? ''
  if (contentType.includes('application/json')) {
    try {
      body = await response.json()
    } catch {
      body = undefined
    }
  }

  if (!response.ok) {
    throw errorFromResponse(response.status, body, response.headers.get('Retry-After'))
  }
  if (body === undefined) {
    throw new ApiError('bad_response', 'The server sent an unexpected response.', response.status)
  }
  return body
}

function isSource(value: unknown): value is Source {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.document === 'string' && typeof v.score === 'number' && Number.isFinite(v.score)
}

/** Validate an /ask response so a malformed body can never crash the UI. */
export function parseAskResponse(body: unknown): AskResponse {
  if (!body || typeof body !== 'object') throw new ApiError('bad_response', 'The server sent an unexpected response.')
  const v = body as Record<string, unknown>
  if (typeof v.answer !== 'string') throw new ApiError('bad_response', 'The server sent an unexpected response.')
  return {
    question: typeof v.question === 'string' ? v.question : '',
    answer: v.answer,
    sources: Array.isArray(v.sources) ? v.sources.filter(isSource) : [],
    retrieved_chunks:
      typeof v.retrieved_chunks === 'number' && Number.isFinite(v.retrieved_chunks) ? v.retrieved_chunks : 0,
  }
}

export async function askQuestion(question: string, signal?: AbortSignal): Promise<AskResponse> {
  const trimmed = question.trim()
  if (!trimmed) throw new ApiError('validation', 'Please type a question first.')
  if (trimmed.length > MAX_QUESTION_LENGTH) {
    throw new ApiError('validation', `Questions can be at most ${MAX_QUESTION_LENGTH} characters.`)
  }
  const body = await request(
    '/ask',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: trimmed }),
    },
    ASK_TIMEOUT_MS,
    signal,
  )
  return parseAskResponse(body)
}

const UPLOAD_DISABLED: ApiConfig = { upload: { enabled: false } }

/**
 * Optional endpoint. Any failure (including 404 from a backend that does not
 * implement it) means "no upload support" rather than an error.
 */
export async function fetchConfig(signal?: AbortSignal): Promise<ApiConfig> {
  try {
    const body = await request('/config', { method: 'GET' }, 10_000, signal)
    const upload = (body as { upload?: unknown })?.upload
    if (!upload || typeof upload !== 'object') return UPLOAD_DISABLED
    const u = upload as Record<string, unknown>
    return {
      upload: {
        enabled: u.enabled === true,
        max_bytes: typeof u.max_bytes === 'number' && u.max_bytes > 0 ? u.max_bytes : undefined,
        accepted_types: Array.isArray(u.accepted_types)
          ? u.accepted_types.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase())
          : undefined,
      },
    }
  } catch {
    return UPLOAD_DISABLED
  }
}

export async function listDocuments(signal?: AbortSignal): Promise<DocumentInfo[]> {
  const body = (await request('/documents', { method: 'GET' }, 15_000, signal)) as Partial<DocumentsResponse>
  if (!Array.isArray(body?.documents)) return []
  return body.documents
    .filter((d): d is DocumentInfo => !!d && typeof (d as DocumentInfo).name === 'string')
    .map((d) => ({ name: d.name, chunks: typeof d.chunks === 'number' ? d.chunks : undefined }))
}

export async function uploadDocument(file: File, signal?: AbortSignal): Promise<UploadResponse> {
  const form = new FormData()
  form.append('file', file, file.name)
  // No Content-Type header: the browser sets multipart/form-data with its boundary.
  const body = (await request('/documents', { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS, signal)) as Partial<UploadResponse>
  return {
    document: typeof body?.document === 'string' ? body.document : file.name,
    chunks: typeof body?.chunks === 'number' ? body.chunks : 0,
  }
}
