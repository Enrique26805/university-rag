/** Questions longer than this are rejected before sending. */
export const MAX_QUESTION_LENGTH = 2000

/** Hard ceiling for uploads, whatever the server advertises. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

/** File types the frontend will ever send. The server may narrow this list. */
export const ACCEPTED_UPLOAD_TYPES: Record<string, readonly string[]> = {
  '.pdf': ['application/pdf'],
  '.md': ['text/markdown', 'text/x-markdown', 'text/plain', ''],
  '.txt': ['text/plain', ''],
}

/** How long to wait for an answer before giving up. Local LLMs can be slow. */
export const ASK_TIMEOUT_MS = 120_000

/** How long to wait for an upload (indexing included). */
export const UPLOAD_TIMEOUT_MS = 300_000
