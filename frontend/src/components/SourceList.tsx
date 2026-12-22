import type { Source } from '../api/types'
import { formatScore } from '../lib/sanitize'

interface Props {
  sources: Source[]
  retrievedChunks: number
}

export default function SourceList({ sources, retrievedChunks }: Props) {
  if (sources.length === 0) return null
  return (
    <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-700">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
        Sources
        {retrievedChunks > 0 && (
          <span className="font-normal">
            {' '}
            · based on {retrievedChunks} passage{retrievedChunks === 1 ? '' : 's'}
          </span>
        )}
      </p>
      <ol className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Sources used for this answer">
        {sources.map((source, index) => (
          <li
            key={`${source.document}-${index}`}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            title={`Relevance score ${source.score}`}
          >
            <span aria-hidden="true" className="text-slate-400">
              [{index + 1}]
            </span>
            <span className="truncate">{source.document}</span>
            <span className="shrink-0 tabular-nums text-slate-400" aria-label={`relevance score ${formatScore(source.score)}`}>
              {formatScore(source.score)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
