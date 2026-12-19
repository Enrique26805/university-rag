import { ACCEPTED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from './limits'
import type { UploadConfig } from '../api/types'

export type FileCheck = { ok: true } | { ok: false; message: string }

const MAX_NAME_LENGTH = 200

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot).toLowerCase()
}

/** Extensions allowed by both the frontend and (if it says) the server. */
export function allowedExtensions(config?: UploadConfig): string[] {
  const ours = Object.keys(ACCEPTED_UPLOAD_TYPES)
  const theirs = config?.accepted_types?.map((t) => (t.startsWith('.') ? t : `.${t}`))
  return theirs && theirs.length > 0 ? ours.filter((ext) => theirs.includes(ext)) : ours
}

/** The smaller of our hard limit and the server's advertised limit. */
export function maxUploadBytes(config?: UploadConfig): number {
  return config?.max_bytes ? Math.min(MAX_UPLOAD_BYTES, config.max_bytes) : MAX_UPLOAD_BYTES
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MB`
}

interface FileLike {
  name: string
  size: number
  type: string
}

/** Cheap checks on name, extension, MIME type and size. */
export function checkFileMeta(file: FileLike, config?: UploadConfig): FileCheck {
  const name = file.name
  if (!name || name.length > MAX_NAME_LENGTH) {
    return { ok: false, message: `File names must be between 1 and ${MAX_NAME_LENGTH} characters.` }
  }
  // eslint-disable-next-line no-control-regex
  if (/[\\/\u0000-\u001f]/.test(name) || name.startsWith('.')) {
    return { ok: false, message: 'That file name is not allowed.' }
  }
  const ext = extensionOf(name)
  const allowed = allowedExtensions(config)
  if (!allowed.includes(ext)) {
    return { ok: false, message: `Only ${allowed.join(', ')} files can be uploaded.` }
  }
  const mimes = ACCEPTED_UPLOAD_TYPES[ext] ?? []
  if (!mimes.includes(file.type.toLowerCase())) {
    return { ok: false, message: `That file does not look like a ${ext} file.` }
  }
  if (file.size === 0) return { ok: false, message: 'That file is empty.' }
  const max = maxUploadBytes(config)
  if (file.size > max) {
    return { ok: false, message: `Files can be at most ${formatBytes(max)}. This one is ${formatBytes(file.size)}.` }
  }
  return { ok: true }
}

/** Check the first bytes match the claimed type (PDF magic number, no binary in text). */
export function checkFileContent(ext: string, head: Uint8Array): FileCheck {
  if (ext === '.pdf') {
    const magic = [0x25, 0x50, 0x44, 0x46, 0x2d] // "%PDF-"
    const ok = magic.every((byte, i) => head[i] === byte)
    return ok ? { ok: true } : { ok: false, message: 'That file is not a valid PDF.' }
  }
  if (head.includes(0)) return { ok: false, message: 'That file looks binary, not text.' }
  return { ok: true }
}

/** Full check, including reading the first 4 KB of the file. */
export async function validateFile(file: File, config?: UploadConfig): Promise<FileCheck> {
  const meta = checkFileMeta(file, config)
  if (!meta.ok) return meta
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
  return checkFileContent(extensionOf(file.name), head)
}
