import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { ApiError, listDocuments, uploadDocument } from '../api/client'
import type { DocumentInfo, UploadConfig } from '../api/types'
import { allowedExtensions, formatBytes, maxUploadBytes, validateFile } from '../lib/upload'

type Status =
  | { kind: 'idle' }
  | { kind: 'uploading'; name: string }
  | { kind: 'done'; message: string }
  | { kind: 'error'; message: string }

export default function DocumentsPanel({ config }: { config: UploadConfig }) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [documents, setDocuments] = useState<DocumentInfo[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [dragging, setDragging] = useState(false)
  const extensions = allowedExtensions(config)
  const maxBytes = maxUploadBytes(config)

  const refresh = useCallback((signal?: AbortSignal) => {
    return listDocuments(signal).then(
      (docs) => {
        setDocuments(docs)
        setListError(null)
      },
      (error: unknown) => {
        if (error instanceof ApiError && error.kind === 'aborted') return
        setListError(error instanceof ApiError ? error.message : 'Could not load the document list.')
      },
    )
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])

  async function handleFile(file: File | undefined) {
    if (!file || status.kind === 'uploading') return
    const check = await validateFile(file, config)
    if (!check.ok) {
      setStatus({ kind: 'error', message: check.message })
      return
    }
    setStatus({ kind: 'uploading', name: file.name })
    try {
      const result = await uploadDocument(file)
      setStatus({
        kind: 'done',
        message: `Added ${result.document}${result.chunks ? ` (${result.chunks} passages)` : ''}. You can ask about it now.`,
      })
      void refresh()
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof ApiError ? error.message : 'Upload failed. Please try again.' })
    } finally {
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer.files.length > 1) {
      setStatus({ kind: 'error', message: 'Please upload one file at a time.' })
      return
    }
    void handleFile(event.dataTransfer.files[0])
  }

  const uploading = status.kind === 'uploading'

  return (
    <section aria-labelledby="docs-heading" className="flex h-full min-h-0 flex-col gap-4 p-4">
      <div>
        <h2 id="docs-heading" className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Knowledge base
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Documents the assistant answers from.</p>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-xl border-2 border-dashed p-4 text-center text-sm transition-colors ${
          dragging
            ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-950'
            : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
        }`}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={extensions.join(',')}
          className="sr-only"
          disabled={uploading}
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
        <label
          htmlFor={inputId}
          className={`inline-block cursor-pointer rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-within:outline-2 ${
            uploading ? 'pointer-events-none opacity-60' : ''
          }`}
        >
          {uploading ? 'Uploading…' : 'Choose a file'}
        </label>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          or drop it here · {extensions.join(', ')} · up to {formatBytes(maxBytes)}
        </p>
      </div>

      <div aria-live="polite" className="min-h-5 text-xs">
        {status.kind === 'uploading' && (
          <output className="block text-slate-600 dark:text-slate-300">Uploading and indexing {status.name}…</output>
        )}
        {status.kind === 'done' && <p className="text-emerald-700 dark:text-emerald-400">{status.message}</p>}
        {status.kind === 'error' && (
          <p className="text-red-700 dark:text-red-400" role="alert">
            {status.message}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {listError && <p className="text-xs text-red-700 dark:text-red-400">{listError}</p>}
        {!listError && documents === null && <p className="text-xs text-slate-400">Loading documents…</p>}
        {documents && documents.length === 0 && <p className="text-xs text-slate-400">No documents yet.</p>}
        {documents && documents.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
            {documents.map((doc) => (
              <li key={doc.name} className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200">
                <span className="truncate" title={doc.name}>
                  {doc.name}
                </span>
                {doc.chunks !== undefined && <span className="shrink-0 tabular-nums text-slate-400">{doc.chunks} passages</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
