import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from './Markdown'

const render = (text: string) => renderToStaticMarkup(<Markdown text={text} />)

describe('Markdown (model output)', () => {
  it('renders ordinary Markdown', () => {
    const html = render('**Six** layers\n\n- encoder\n- decoder\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    expect(html).toContain('<strong>Six</strong>')
    expect(html).toContain('<li>encoder</li>')
    expect(html).toContain('<table>')
  })

  it('drops raw HTML instead of rendering it', () => {
    const html = render('Hi <img src=x onerror=alert(1)> <script>alert(1)</script><iframe src="https://evil"></iframe>')
    expect(html).not.toMatch(/<img|<script|<iframe|onerror/i)
  })

  it('neutralises dangerous links and images', () => {
    const html = render('[click](javascript:alert(1)) ![pixel](https://tracker.example/p.gif) [ok](https://arxiv.org)')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<img')
    expect(html).toContain('href="https://arxiv.org/"')
    expect(html).toContain('rel="noopener noreferrer nofollow"')
  })
})
