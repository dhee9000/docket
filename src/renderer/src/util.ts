import type { Bridge, Column } from '@shared/types'

declare global {
  interface Window { docket: Bridge }
}

export const api = window.docket

export const fmtMinutes = (m: number): string => {
  const h = Math.floor(m / 60)
  const r = Math.round(m % 60)
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`
}

export const clock = (ms: number): string => {
  const m = Math.floor(ms / 60_000)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/** "90", "90m", "1h", "1.5h", "1h 30m" → minutes. Null when it isn't a duration. */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s))
  const m = /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m?)?$/.exec(s)
  if (!m || (!m[1] && !m[2])) return null
  return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0))
}

export function ago(iso: string | number): string {
  const t = typeof iso === 'number' ? iso : Date.parse(iso)
  if (!t) return ''
  const mins = Math.round((Date.now() - t) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`
  const days = Math.round(mins / 1440)
  return days < 30 ? `${days}d ago` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export const initials = (name: string): string => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

/** Which carbon-copy colour a column wears: white, canary, pink, mint. */
export function tone(col: Column, all: Column[]): 'white' | 'canary' | 'pink' | 'mint' {
  if (col.category === 'done') return 'mint'
  if (col.category === 'todo') return 'white'
  return all.filter((c) => c.category === 'doing')[0]?.id === col.id ? 'canary' : 'pink'
}

export const isTyping = (el: EventTarget | null): boolean => {
  const n = el as HTMLElement | null
  return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.isContentEditable)
}
