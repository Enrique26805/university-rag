import { useState } from 'react'
import ChatWindow from './components/ChatWindow'
import DocumentsPanel from './components/DocumentsPanel'
import { useApiConfig } from './hooks/useApiConfig'

export default function App() {
  const { config } = useApiConfig()
  const [resetKey, setResetKey] = useState(0)
  const [docsOpen, setDocsOpen] = useState(false)
  const uploadEnabled = config.upload.enabled

  return (
    <div className="flex h-dvh flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <a
        href="#question"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to question box
      </a>
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5">
          <img src="/favicon.svg" alt="" width={28} height={28} className="size-7" />
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold leading-tight">UniRAG</h1>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">University knowledge assistant</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {uploadEnabled && (
            <button
              type="button"
              onClick={() => setDocsOpen((open) => !open)}
              aria-expanded={docsOpen}
              aria-controls="docs-panel"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 lg:hidden dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Documents
            </button>
          )}
          <button
            type="button"
            onClick={() => setResetKey((key) => key + 1)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            New chat
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="min-h-0 min-w-0 flex-1 bg-white dark:bg-slate-900">
          <ChatWindow key={resetKey} />
        </main>
        {uploadEnabled && (
          <aside
            id="docs-panel"
            className={`${
              docsOpen ? 'fixed inset-x-0 bottom-0 top-[57px] z-40 block' : 'hidden'
            } w-full border-l border-slate-200 bg-slate-50 lg:static lg:block lg:w-80 dark:border-slate-800 dark:bg-slate-950`}
          >
            <DocumentsPanel config={config.upload} />
          </aside>
        )}
      </div>
    </div>
  )
}
