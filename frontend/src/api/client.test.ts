import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, askQuestion, errorFromResponse, extractDetail, fetchConfig, parseAskResponse } from './client'

afterEach(() => vi.unstubAllGlobals())

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

describe('extractDetail', () => {
  it('reads string details and truncates long ones', () => {
    expect(extractDetail({ detail: 'Bad file' })).toBe('Bad file')
    expect(extractDetail({ detail: 'x'.repeat(500) })?.length).toBe(301)
  })
  it('reads FastAPI validation errors', () => {
    expect(extractDetail({ detail: [{ msg: 'String should have at least 1 character' }] })).toBe(
      'String should have at least 1 character',
    )
  })
  it('ignores anything else', () => {
    expect(extractDetail(null)).toBeUndefined()
    expect(extractDetail({ detail: 42 })).toBeUndefined()
  })
})

describe('errorFromResponse', () => {
  it('never shows 5xx details', () => {
    const error = errorFromResponse(503, { detail: 'LLM backend unavailable: connection refused at 10.0.0.5' }, null)
    expect(error.kind).toBe('unavailable')
    expect(error.message).not.toContain('10.0.0.5')
    expect(error.retryable).toBe(true)
  })
  it('maps 429 with Retry-After', () => {
    const error = errorFromResponse(429, {}, '30')
    expect(error.kind).toBe('rate_limited')
    expect(error.retryAfterSeconds).toBe(30)
    expect(error.message).toContain('30 seconds')
  })
  it('maps 429 without Retry-After (daily plan limit) to a "try later" message', () => {
    const error = errorFromResponse(429, undefined, null)
    expect(error.kind).toBe('rate_limited')
    expect(error.message).toContain('try again later')
  })
  it('shows 4xx details', () => {
    expect(errorFromResponse(413, { detail: 'Max 5 MB' }, null).message).toBe('Max 5 MB')
    expect(errorFromResponse(422, { detail: [{ msg: 'too short' }] }, null).kind).toBe('validation')
  })
})

describe('parseAskResponse', () => {
  it('keeps valid fields and drops malformed sources', () => {
    const parsed = parseAskResponse({
      question: 'q',
      answer: 'a',
      sources: [{ document: 'rnn.md', score: 1.5 }, { document: 3 }, null],
      retrieved_chunks: 3,
    })
    expect(parsed.sources).toEqual([{ document: 'rnn.md', score: 1.5 }])
    expect(parsed.retrieved_chunks).toBe(3)
  })
  it('rejects a body without an answer', () => {
    expect(() => parseAskResponse({ sources: [] })).toThrow(ApiError)
  })
})

describe('askQuestion', () => {
  it('posts JSON to the same-origin /api/ask', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { question: 'hi', answer: 'hello', sources: [], retrieved_chunks: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await askQuestion('  hi  ')
    expect(result.answer).toBe('hello')
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/ask')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('same-origin')
    expect(JSON.parse(init.body)).toEqual({ question: 'hi' })
  })
  it('rejects empty and over-long questions without calling the API', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(askQuestion('   ')).rejects.toMatchObject({ kind: 'validation' })
    await expect(askQuestion('a'.repeat(2001))).rejects.toMatchObject({ kind: 'validation' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('reports network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(askQuestion('hi')).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('fetchConfig', () => {
  it('treats a missing endpoint as upload disabled', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, { detail: 'Not Found' })))
    expect(await fetchConfig()).toEqual({ upload: { enabled: false } })
  })
  it('reads upload settings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, { upload: { enabled: true, max_bytes: 5_000_000, accepted_types: ['.PDF'] } })),
    )
    expect(await fetchConfig()).toEqual({ upload: { enabled: true, max_bytes: 5_000_000, accepted_types: ['.pdf'] } })
  })
})
