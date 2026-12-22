import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from './index'
import type { Env } from './api'

afterEach(() => vi.unstubAllGlobals())

const ORIGIN = 'https://unirag.example.workers.dev'

function env(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: vi.fn(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })) } as unknown as Fetcher,
    API_ORIGIN: 'https://backend.example.com',
    ...overrides,
  }
}

function ask(body: unknown, headers: Record<string, string> = {}) {
  const text = JSON.stringify(body)
  return new Request(`${ORIGIN}/api/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': String(text.length), ...headers },
    body: text,
  })
}

describe('unirag worker', () => {
  it('forwards /api/ask to the backend without the /api prefix and with the shared secret', async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify({ answer: 'ok' }), { headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', upstream)
    const res = await worker.fetch(ask({ question: 'hi' }, { Cookie: 'CF_Authorization=secret', 'CF-Connecting-IP': '1.2.3.4' }), env({ API_SHARED_SECRET: 's3cret' }))
    expect(res.status).toBe(200)
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://backend.example.com/ask')
    const headers = new Headers(init.headers)
    expect(headers.get('X-UniRAG-Proxy-Secret')).toBe('s3cret')
    expect(headers.get('Cookie')).toBeNull()
    expect(headers.get('X-Forwarded-For')).toBe('1.2.3.4')
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('hides backend 5xx details', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Traceback: /home/app/secret.py' }), { status: 500, headers: { 'Content-Type': 'application/json' } })))
    const res = await worker.fetch(ask({ question: 'hi' }), env())
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain('secret.py')
  })

  it('returns 503 when no backend is configured', async () => {
    const res = await worker.fetch(ask({ question: 'hi' }), env({ API_ORIGIN: undefined }))
    expect(res.status).toBe(503)
  })

  it('rejects unknown routes, wrong methods and cross-site requests before the backend', async () => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    expect((await worker.fetch(new Request(`${ORIGIN}/api/admin`), env())).status).toBe(404)
    expect((await worker.fetch(new Request(`${ORIGIN}/api/ask`), env())).status).toBe(405)
    expect((await worker.fetch(ask({ question: 'hi' }, { Origin: 'https://evil.example' }), env())).status).toBe(403)
    expect((await worker.fetch(ask({ question: 'hi' }, { 'Sec-Fetch-Site': 'cross-site' }), env())).status).toBe(403)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('enforces content type and size limits', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const wrongType = new Request(`${ORIGIN}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'Content-Length': '2' }, body: 'hi' })
    expect((await worker.fetch(wrongType, env())).status).toBe(415)
    expect((await worker.fetch(ask({ question: 'x'.repeat(20_000) }), env())).status).toBe(413)
    const bigUpload = new Request(`${ORIGIN}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': String(50 * 1024 * 1024) },
      body: 'x',
    })
    expect((await worker.fetch(bigUpload, env())).status).toBe(413)
  })

  it('applies the rate limiter to writes', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const limiter = { limit: vi.fn(async () => ({ success: false })) }
    const res = await worker.fetch(ask({ question: 'hi' }), env({ RATE_LIMITER: limiter }))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('60')
  })
})
