import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { safeUrl } from '../lib/sanitize'

/**
 * Renders model output as Markdown, safely:
 * - raw HTML in the answer is dropped (skipHtml), never parsed;
 * - images and other embeds are not rendered (no tracking pixels);
 * - links only keep http(s)/mailto URLs and open in a new tab without a referrer.
 * There is no dangerouslySetInnerHTML anywhere in this app.
 */
const DISALLOWED = ['img', 'iframe', 'object', 'embed', 'script', 'style', 'form', 'input', 'video', 'audio', 'source']

const components: Components = {
  a: ({ href, children }) => {
    const url = href ? safeUrl(href) : ''
    if (!url) return <span>{children}</span>
    return (
      <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
        {children}
      </a>
    )
  },
}

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={DISALLOWED}
        unwrapDisallowed
        urlTransform={safeUrl}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
