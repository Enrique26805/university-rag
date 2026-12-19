import { useState } from 'react'
import type { Source } from '../api/types'
import Markdown from './Markdown'
import SourceList from './SourceList'

export type ChatMessage =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'assistant'; text: string; sources: Source[]; retrievedChunks: number }
  | { id: string; role: 'error'; text: string; question?: string; retryable: boolean }

interface Props {
  message: ChatMessage
  onRetry?: (question: string) => void
  disabled?: boolean
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          /* clipboard can be blocked; nothing to do */
        }
      }}
      className="rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

export default function MessageBubble({ message, onRetry, disabled }: Props) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm sm:max-w-[75%]">
          <span className="sr-only">You asked: </span>
          {message.text}
        </div>
      </div>
    )
  }

  if (message.role === 'error') {
    return (
      <div className="flex justify-start" role="alert">
        <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 sm:max-w-[75%] dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <p>{message.text}</p>
          {message.retryable && message.question && onRetry && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRetry(message.question!)}
              className="mt-2 rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-red-500 disabled:opacity-50 dark:border-red-800 dark:hover:bg-red-900"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex justify-start">
      <article
        aria-label="Answer"
        className="max-w-[92%] break-words rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 shadow-sm sm:max-w-[80%] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      >
        <Markdown text={message.text} />
        <SourceList sources={message.sources} retrievedChunks={message.retrievedChunks} />
        <div className="mt-2 flex justify-end">
          <CopyButton text={message.text} />
        </div>
      </article>
    </div>
  )
}
