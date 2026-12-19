import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { MAX_QUESTION_LENGTH } from '../lib/limits'

interface Props {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onStop: () => void
  loading: boolean
}

export default function Composer({ value, onChange, onSubmit, onStop, loading }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const tooLong = value.length > MAX_QUESTION_LENGTH
  const canSend = !loading && value.trim().length > 0 && !tooLong

  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [value])

  useEffect(() => {
    if (!loading) ref.current?.focus()
  }, [loading])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (canSend) onSubmit()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (canSend) onSubmit()
    }
  }

  return (
    <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-end gap-2">
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <textarea
          id="question"
          ref={ref}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask about your course material…"
          aria-describedby="question-hint"
          aria-invalid={tooLong}
          maxLength={MAX_QUESTION_LENGTH * 2}
          className="max-h-[200px] min-h-[44px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        />
        {loading ? (
          <button
            type="button"
            onClick={onStop}
            className="h-11 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            className="h-11 rounded-xl bg-indigo-600 px-5 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-300 dark:disabled:bg-slate-700"
          >
            Send
          </button>
        )}
      </div>
      <p id="question-hint" className="mt-1.5 flex justify-between px-1 text-xs text-slate-400">
        <span>Enter to send, Shift+Enter for a new line</span>
        <span className={tooLong ? 'font-medium text-red-600' : undefined} aria-live="polite">
          {value.length > MAX_QUESTION_LENGTH * 0.8 ? `${value.length}/${MAX_QUESTION_LENGTH}` : ''}
        </span>
      </p>
    </form>
  )
}
