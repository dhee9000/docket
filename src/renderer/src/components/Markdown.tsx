import type { ReactNode } from 'react'
import { api } from '../util'

// A small renderer for the markdown subset the trackers round-trip. It builds
// React elements directly, so tracker content never reaches the DOM as HTML.

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+)\)|(https?:\/\/[^\s)]+))/g
  let last = 0
  let m: RegExpExecArray | null
  let n = 0
  const link = (label: string, url: string) => (
    <a key={`${key}-${n++}`} href={url} onClick={(e) => { e.preventDefault(); api.call('openExternal', url) }}>{label}</a>
  )
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[2]) out.push(<strong key={`${key}-${n++}`}>{m[2]}</strong>)
    else if (m[3]) out.push(<code key={`${key}-${n++}`}>{m[3]}</code>)
    else if (m[4]) out.push(link(m[4], m[5]))
    else if (m[6]) out.push(link(m[6], m[6]))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const k = `b${i}`
    if (!line.trim()) { i++; continue }
    if (line.startsWith('```')) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++])
      i++
      blocks.push(<pre key={k}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { blocks.push(<h4 key={k}>{inline(h[2], k)}</h4>); i++; continue }
    const bullet = /^\s*[-*]\s+/
    const num = /^\s*\d+[.)]\s+/
    if (bullet.test(line) || num.test(line)) {
      const re = num.test(line) ? num : bullet
      const items: ReactNode[] = []
      while (i < lines.length && re.test(lines[i])) { items.push(<li key={i}>{inline(lines[i].replace(re, ''), `l${i}`)}</li>); i++ }
      blocks.push(re === num ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>)
      continue
    }
    const buf: string[] = []
    while (i < lines.length && lines[i].trim() && !lines[i].startsWith('```') && !/^#{1,6}\s/.test(lines[i]) && !bullet.test(lines[i]) && !num.test(lines[i])) buf.push(lines[i++])
    blocks.push(<p key={k}>{buf.flatMap((b, n) => (n ? [<br key={`br${n}`} />, ...inline(b, `${k}-${n}`)] : inline(b, `${k}-${n}`)))}</p>)
  }
  return <div className="md">{blocks}</div>
}
