import { describe, expect, it } from 'vitest'
import { allowedExtensions, checkFileContent, checkFileMeta, maxUploadBytes } from './upload'

const MB = 1024 * 1024

describe('checkFileMeta', () => {
  it('accepts a normal PDF', () => {
    expect(checkFileMeta({ name: 'lecture 5.pdf', size: 2 * MB, type: 'application/pdf' })).toEqual({ ok: true })
  })
  it('rejects other extensions and mismatched MIME types', () => {
    expect(checkFileMeta({ name: 'virus.exe', size: 10, type: 'application/octet-stream' }).ok).toBe(false)
    expect(checkFileMeta({ name: 'page.html', size: 10, type: 'text/html' }).ok).toBe(false)
    expect(checkFileMeta({ name: 'fake.pdf', size: 10, type: 'text/html' }).ok).toBe(false)
  })
  it('rejects empty, oversized and oddly named files', () => {
    expect(checkFileMeta({ name: 'a.md', size: 0, type: 'text/markdown' }).ok).toBe(false)
    expect(checkFileMeta({ name: 'a.pdf', size: 11 * MB, type: 'application/pdf' }).ok).toBe(false)
    expect(checkFileMeta({ name: '../a.md', size: 5, type: 'text/markdown' }).ok).toBe(false)
    expect(checkFileMeta({ name: '.env.md', size: 5, type: 'text/markdown' }).ok).toBe(false)
  })
  it('honours a narrower server config', () => {
    const config = { enabled: true, max_bytes: 1 * MB, accepted_types: ['.pdf'] }
    expect(allowedExtensions(config)).toEqual(['.pdf'])
    expect(maxUploadBytes(config)).toBe(1 * MB)
    expect(checkFileMeta({ name: 'notes.md', size: 10, type: 'text/markdown' }, config).ok).toBe(false)
    expect(checkFileMeta({ name: 'a.pdf', size: 2 * MB, type: 'application/pdf' }, config).ok).toBe(false)
  })
  it('never goes above the frontend ceiling', () => {
    expect(maxUploadBytes({ enabled: true, max_bytes: 500 * MB })).toBe(10 * MB)
  })
})

describe('checkFileContent', () => {
  it('checks the PDF magic number', () => {
    expect(checkFileContent('.pdf', new TextEncoder().encode('%PDF-1.7')).ok).toBe(true)
    expect(checkFileContent('.pdf', new TextEncoder().encode('<html>')).ok).toBe(false)
  })
  it('rejects binary text files', () => {
    expect(checkFileContent('.md', new Uint8Array([0x23, 0x00, 0x41])).ok).toBe(false)
    expect(checkFileContent('.md', new TextEncoder().encode('# Notes')).ok).toBe(true)
  })
})
