/**
 * API handling for the "unirag" Worker (entry point: ./index.ts).
 *
 * - Static assets (the Vite build in ./dist) are served by Cloudflare directly;
 *   wrangler.jsonc only runs this script for /api/*.
 * - /api/* is the API surface described in docs/API_CONTRACT.md. By default it is
 *   forwarded to the RAG backend at API_ORIGIN with the /api prefix removed, so
 *   /api/ask -> ${API_ORIGIN}/ask (the existing FastAPI route).
 *
 * When the AI and VECTORIZE bindings exist (see wrangler.jsonc), the API runs inside
 * this Worker instead (./rag.ts: Workers AI, Vectorize and D1) and API_ORIGIN is ignored.
 * The guards in front of it (routing, same-origin check, size limits, rate limiting)
 * are the same either way.
 */

import {
  ADMIN_INDEX_PATH,
  MAX_ADMIN_BODY_BYTES,
  handleAdminIndex,
  handleAsk,
  isAdmin,
  type AiBinding,
  type D1Binding,
  type VectorizeBinding,
} from './rag'

/** Minimal shape of the Workers Rate Limiting binding. */
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface Env {
  ASSETS: Fetcher
  /** Origin of the RAG backend, e.g. "https://unirag-api.example.com". No trailing slash. */
  API_ORIGIN?: string
  /** Secret sent to the backend as X-UniRAG-Proxy-Secret. Set with `wrangler secret put`. */
  API_SHARED_SECRET?: string
  /** Optional rate limiting binding, keyed by client IP. */
  RATE_LIMITER?: RateLimiter
  /** Workers AI. With VECTORIZE, switches the API to run inside this Worker. */
  AI?: AiBinding
  /** Vectorize index holding the document chunks. */
  VECTORIZE?: VectorizeBinding
  /** D1 database with the BM25 full-text index. Optional: without it, search is vector-only. */
  DB?: D1Binding
  /** Bearer token for POST /api/admin/index. Set with `wrangler secret put`; delete it when indexing is done. */
  ADMIN_TOKEN?: string
}

export const API_PREFIX = '/api'
export const MAX_JSON_BODY_BYTES = 16 * 1024
export const MAX_UPLOAD_BODY_BYTES = 10 * 1024 * 1024 + 64 * 1024 // file + multipart overhead
const UPSTREAM_TIMEOUT_MS = 120_000
const UPLOAD_UPSTREAM_TIMEOUT_MS = 300_000

interface Route {
  methods: readonly string[]
  body?: 'json' | 'multipart'
  /** Overrides the default body size limit for this route. */
  maxBytes?: number
}

/** Every API route the frontend uses. Anything else is a 404 and never reaches the backend. */
export const ROUTES: Record<string, Route> = {
  '/api/ask': { methods: ['POST'], body: 'json' },
  '/api/config': { methods: ['GET'] },
  '/api/documents': { methods: ['GET', 'POST'], body: 'multipart' },
  [ADMIN_INDEX_PATH]: { methods: ['POST'], body: 'json', maxBytes: MAX_ADMIN_BODY_BYTES },
}

export function json(status: number, body: unknown, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  })
}

/** Reject requests a browser sent from another site (CSRF). No CORS headers are ever sent. */
export function isCrossSite(request: Request, url: URL): boolean {
  const site = request.headers.get('Sec-Fetch-Site')
  if (site && site !== 'same-origin' && site !== 'none') return true
  const origin = request.headers.get('Origin')
  if (origin && origin !== url.origin) return true
  return false
}

function contentLength(request: Request): number | null {
  const value = request.headers.get('Content-Length')
  if (value === null) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

async function forwardToBackend(request: Request, env: Env, url: URL, timeoutMs: number): Promise<Response> {
  if (!env.API_ORIGIN) return json(503, { detail: 'The API backend is not configured.' })

  let target: URL
  try {
    target = new URL(url.pathname.slice(API_PREFIX.length) + url.search, env.API_ORIGIN)
  } catch {
    return json(503, { detail: 'The API backend is not configured.' })
  }

  // Forward only what the backend needs. Cookies (including Cloudflare Access
  // tokens) and any client-sent auth stay at the edge.
  const headers = new Headers()
  for (const name of ['Content-Type', 'Accept', 'Content-Length']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  const ip = request.headers.get('CF-Connecting-IP')
  if (ip) headers.set('X-Forwarded-For', ip)
  headers.set('X-Forwarded-Proto', 'https')
  if (env.API_SHARED_SECRET) headers.set('X-UniRAG-Proxy-Secret', env.API_SHARED_SECRET)

  let upstream: Response
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return json(timedOut ? 504 : 502, { detail: 'The API backend did not respond.' })
  }

  // Never pass backend internals (stack traces, exception text) to the browser.
  if (upstream.status >= 500) {
    const status = upstream.status === 503 || upstream.status === 504 ? upstream.status : 502
    return json(status, { detail: 'The API backend is unavailable.' })
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    return json(502, { detail: 'The API backend sent an unexpected redirect.' })
  }

  const out = new Headers({ 'Cache-Control': 'no-store' })
  const type = upstream.headers.get('Content-Type')
  if (type) out.set('Content-Type', type)
  const retryAfter = upstream.headers.get('Retry-After')
  if (retryAfter) out.set('Retry-After', retryAfter)
  return new Response(upstream.body, { status: upstream.status, headers: out })
}

export async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const route = ROUTES[url.pathname]
  if (!route) return json(404, { detail: 'Not found.' })

  const local = env.AI && env.VECTORIZE ? { AI: env.AI, VECTORIZE: env.VECTORIZE, DB: env.DB, ADMIN_TOKEN: env.ADMIN_TOKEN } : null
  // The admin route only exists in local mode while ADMIN_TOKEN is set.
  if (url.pathname === ADMIN_INDEX_PATH && (!local || !env.ADMIN_TOKEN)) return json(404, { detail: 'Not found.' })

  if (!route.methods.includes(request.method)) {
    return json(405, { detail: 'Method not allowed.' }, { Allow: route.methods.join(', ') })
  }

  if (isCrossSite(request, url)) return json(403, { detail: 'Cross-site requests are not allowed.' })

  if (request.method === 'POST') {
    const type = (request.headers.get('Content-Type') ?? '').toLowerCase()
    const isUpload = route.body === 'multipart'
    if (isUpload && !type.startsWith('multipart/form-data')) {
      return json(415, { detail: 'Uploads must be sent as multipart/form-data.' })
    }
    if (!isUpload && !type.startsWith('application/json')) {
      return json(415, { detail: 'Requests must be sent as application/json.' })
    }
    const length = contentLength(request)
    const max = route.maxBytes ?? (isUpload ? MAX_UPLOAD_BODY_BYTES : MAX_JSON_BODY_BYTES)
    if (length === null) return json(411, { detail: 'Content-Length is required.' })
    if (length > max) return json(413, { detail: isUpload ? 'That file is too large.' : 'That request is too large.' })
  }

  // An authorized indexing run skips the rate limit; every other caller is limited.
  const admin = local !== null && url.pathname === ADMIN_INDEX_PATH && (await isAdmin(request, local))

  if (env.RATE_LIMITER && request.method !== 'GET' && !admin) {
    const key = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    const { success } = await env.RATE_LIMITER.limit({ key })
    if (!success) return json(429, { detail: 'Too many requests.' }, { 'Retry-After': '60' })
  }

  if (local) {
    if (url.pathname === ADMIN_INDEX_PATH) {
      return admin ? handleAdminIndex(request, local) : json(401, { detail: 'Not allowed.' })
    }
    if (url.pathname === '/api/ask') return handleAsk(request, local)
    if (url.pathname === '/api/config') return json(200, { upload: { enabled: false } })
    if (url.pathname === '/api/documents') {
      return request.method === 'GET'
        ? json(200, { documents: [] })
        : json(403, { detail: 'Uploads are turned off on this site.' })
    }
    return json(404, { detail: 'Not found.' })
  }

  const timeout = url.pathname === '/api/documents' && request.method === 'POST' ? UPLOAD_UPSTREAM_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS
  return forwardToBackend(request, env, url, timeout)
}
