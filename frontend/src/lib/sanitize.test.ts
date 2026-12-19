import { describe, expect, it } from 'vitest'
import { safeUrl } from './sanitize'

describe('safeUrl', () => {
  it('keeps http(s) and mailto links', () => {
    expect(safeUrl('https://arxiv.org/abs/1706.03762')).toBe('https://arxiv.org/abs/1706.03762')
    expect(safeUrl('mailto:prof@example.edu')).toBe('mailto:prof@example.edu')
  })
  it('drops dangerous or relative URLs', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('')
    expect(safeUrl(' JaVaScRiPt:alert(1)')).toBe('')
    expect(safeUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(safeUrl('vbscript:msgbox')).toBe('')
    expect(safeUrl('/api/documents')).toBe('')
    expect(safeUrl('')).toBe('')
  })
})
