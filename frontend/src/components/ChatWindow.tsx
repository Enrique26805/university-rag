import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, askQuestion } from '../api/client'
import Composer from './Composer'
import MessageBubble, { type ChatMessage } from './MessageBubble'

const EXAMPLES = [
  'How many identical layers are stacked in the Transformer encoder?',
  'What problem does residual learning solve?',
  'What does the receptive field of a convolution depend on?',
  'How does momentum help gradient descent?',
]

let counter = 0
const nextId = () => `m${Date.now().toString(36)}${(counter++).toString(36)}`

/** Remounted (via `key`) for "New chat", which also aborts any request in flight. */
export default function ChatWindow() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, loading])

  useEffect(
    () => () => {
      const running = abortRef.current
      abortRef.current = null
      running?.abort()
    },
    [],
  )

  const send = useCallback(async (question: string, addUserMessage: boolean) => {
    const trimmed = question.trim()
    if (!trimmed) return
    const previous = abortRef.current
    const controller = new AbortController()
    abortRef.current = controller
    previous?.abort()

    setMessages((prev) => {
      // A retry replaces the error it is retrying.
      const base = addUserMessage ? prev : prev.filter((m) => !(m.role === 'error' && m.question === trimmed))
      return addUserMessage ? [...base, { id: nextId(), role: 'user', text: trimmed }] : base
    })
    setLoading(true)

    try {
      const data = await askQuestion(trimmed, controller.signal)
      if (abortRef.current !== controller) return
      setMessages((prev) => [
        ...prev,
        { id: nextId(), role: 'assistant', text: data.answer, sources: data.sources, retrievedChunks: data.retrieved_chunks },
      ])
    } catch (error) {
      // Superseded by a newer question or cleared by "New chat": stay quiet.
      if (abortRef.current !== controller) return
      const apiError = error instanceof ApiError ? error : new ApiError('server', 'Something went wrong. Please try again.')
      if (apiError.kind === 'aborted') {
        setMessages((prev) => [...prev, { id: nextId(), role: 'error', text: 'Stopped. Ask again whenever you are ready.', question: trimmed, retryable: true }])
      } else {
        setMessages((prev) => [...prev, { id: nextId(), role: 'error', text: apiError.message, question: trimmed, retryable: apiError.retryable }])
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }, [])

  function submit() {
    const question = input
    setInput('')
    void send(question, true)
  }

  return (
    <section aria-label="Chat" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5" aria-live="polite" aria-busy={loading} aria-relevant="additions">
        {messages.length === 0 && !loading ? (
          <div className="mx-auto mt-6 max-w-lg text-center sm:mt-12">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Ask your course material anything</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Answers come only from the indexed lecture slides, papers and notes, with the sources they used.
            </p>
            <ul className="mt-6 grid gap-2 sm:grid-cols-2" aria-label="Example questions">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    onClick={() => void send(example, true)}
                    className="h-full w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left text-sm text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-slate-700"
                  >
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} disabled={loading} onRetry={(q) => void send(q, false)} />
            ))}
            {loading && (
              <output className="flex justify-start">
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                  <span className="flex gap-1" aria-hidden="true">
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.3s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.15s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400" />
                  </span>
                  Searching the documents and writing an answer…
                </div>
              </output>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>
      <Composer value={input} onChange={setInput} onSubmit={submit} onStop={() => abortRef.current?.abort()} loading={loading} />
    </section>
  )
}
