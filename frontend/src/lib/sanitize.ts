const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/**
 * URL filter for links in model output. Anything that is not an absolute
 * http(s) or mailto URL (javascript:, data:, vbscript:, relative paths…) is dropped.
 */
export function safeUrl(url: string): string {
  const value = url.trim()
  if (!value) return ''
  try {
    const parsed = new URL(value)
    return SAFE_PROTOCOLS.has(parsed.protocol) ? parsed.href : ''
  } catch {
    return ''
  }
}

/** Short label for a relevance score; the raw number is kept for the tooltip. */
export function formatScore(score: number): string {
  return Number.isFinite(score) ? score.toFixed(2) : '–'
}
