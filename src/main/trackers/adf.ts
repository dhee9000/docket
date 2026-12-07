// Jira Cloud stores rich text as Atlassian Document Format. The app works in
// plain markdown, so these two functions translate at the boundary.

type Node = { type: string; text?: string; content?: Node[]; attrs?: Record<string, any>; marks?: { type: string; attrs?: any }[] }

function inline(text: string): Node[] {
  const out: Node[] = []
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+)\)|(https?:\/\/[^\s)]+))/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) })
    if (m[2]) out.push({ type: 'text', text: m[2], marks: [{ type: 'strong' }] })
    else if (m[3]) out.push({ type: 'text', text: m[3], marks: [{ type: 'code' }] })
    else if (m[4]) out.push({ type: 'text', text: m[4], marks: [{ type: 'link', attrs: { href: m[5] } }] })
    else if (m[6]) out.push({ type: 'text', text: m[6], marks: [{ type: 'link', attrs: { href: m[6] } }] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

const para = (text: string): Node => ({ type: 'paragraph', content: inline(text) })

export function toAdf(md: string): { type: 'doc'; version: 1; content: Node[] } {
  const lines = (md ?? '').replace(/\r/g, '').split('\n')
  const content: Node[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim()
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++])
      i++
      content.push({ type: 'codeBlock', attrs: lang ? { language: lang } : {}, content: code.length ? [{ type: 'text', text: code.join('\n') }] : [] })
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { content.push({ type: 'heading', attrs: { level: h[1].length }, content: inline(h[2]) }); i++; continue }
    const isBullet = (s: string) => /^\s*[-*]\s+/.test(s)
    const isNum = (s: string) => /^\s*\d+[.)]\s+/.test(s)
    if (isBullet(line) || isNum(line)) {
      const ordered = isNum(line)
      const test = ordered ? isNum : isBullet
      const items: Node[] = []
      while (i < lines.length && test(lines[i])) {
        const text = lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, '')
        items.push({ type: 'listItem', content: [para(text)] })
        i++
      }
      content.push({ type: ordered ? 'orderedList' : 'bulletList', content: items })
      continue
    }
    const buf: string[] = []
    while (i < lines.length && lines[i].trim() && !lines[i].startsWith('```') && !/^(#{1,6})\s/.test(lines[i]) && !isBullet(lines[i]) && !isNum(lines[i])) buf.push(lines[i++])
    const nodes: Node[] = []
    buf.forEach((b, n) => { if (n) nodes.push({ type: 'hardBreak' }); nodes.push(...inline(b)) })
    content.push({ type: 'paragraph', content: nodes })
  }
  return { type: 'doc', version: 1, content }
}

export function fromAdf(doc: unknown): string {
  if (!doc) return ''
  if (typeof doc === 'string') return doc
  const walk = (n: Node, depth = 0): string => {
    const kids = (sep = '') => (n.content ?? []).map((c) => walk(c, depth)).join(sep)
    switch (n.type) {
      case 'doc': return (n.content ?? []).map((c) => walk(c)).join('\n\n')
      case 'paragraph': return kids()
      case 'heading': return '#'.repeat(n.attrs?.level ?? 2) + ' ' + kids()
      case 'text': {
        let t = n.text ?? ''
        for (const m of n.marks ?? []) {
          if (m.type === 'strong') t = `**${t}**`
          else if (m.type === 'code') t = '`' + t + '`'
          else if (m.type === 'link' && m.attrs?.href && m.attrs.href !== t) t = `[${t}](${m.attrs.href})`
        }
        return t
      }
      case 'hardBreak': return '\n'
      case 'bulletList': return (n.content ?? []).map((c) => '  '.repeat(depth) + '- ' + walk(c, depth + 1)).join('\n')
      case 'orderedList': return (n.content ?? []).map((c, i) => '  '.repeat(depth) + `${i + 1}. ` + walk(c, depth + 1)).join('\n')
      case 'listItem': return (n.content ?? []).map((c) => walk(c, depth)).join('\n')
      case 'codeBlock': return '```' + (n.attrs?.language ?? '') + '\n' + kids() + '\n```'
      case 'blockquote': return kids('\n').split('\n').map((l) => '> ' + l).join('\n')
      case 'mention': return n.attrs?.text ?? '@someone'
      case 'emoji': return n.attrs?.text ?? n.attrs?.shortName ?? ''
      case 'inlineCard': case 'blockCard': return n.attrs?.url ?? ''
      case 'rule': return '---'
      case 'mediaSingle': case 'mediaGroup': case 'media': return '[attachment]'
      default: return kids()
    }
  }
  return walk(doc as Node).trim()
}
