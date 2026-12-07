import { useEffect, useRef } from 'react'
import type { BoardData, Issue } from '@shared/types'
import { BoardView } from './views/BoardView'
import { Catchup } from './views/Catchup'
import { MyWork } from './views/MyWork'
import { Rules } from './views/Rules'
import { SettingsView } from './views/SettingsView'
import { IssuePanel } from './components/IssuePanel'
import { Overlays } from './components/Overlays'
import { Sidebar } from './components/Sidebar'
import { Tape } from './components/Tape'
import { useStore, type View } from './store'
import { api, isTyping } from './util'

/** Issues per column after the filter, in the order they're drawn. Shared by the board and the keyboard. */
export function grid(data: BoardData | null, filter: string): Issue[][] {
  if (!data) return []
  const q = filter.trim().toLowerCase()
  const match = (i: Issue) => {
    if (!q) return true
    if (q === '@me') return !!data.me && i.assignee?.id === data.me.id
    return `${i.key} ${i.title} ${i.assignee?.name ?? ''} ${i.labels.join(' ')} ${i.type}`.toLowerCase().includes(q)
  }
  return data.columns.map((c) => data.issues.filter((i) => i.columnId === c.id && match(i)))
}

export function App() {
  const s = useStore()
  const g = useRef(0)

  useEffect(() => {
    s.init()
    const offs = [
      api.on('settings', (x) => useStore.getState().setSettings(x)),
      api.on('toast', (t) => useStore.getState().toast(t.text, t.tone)),
      api.on('changed', () => useStore.getState().refresh(true)),
      api.on('navigate', (v: View) => { const st = useStore.getState(); v === 'catchup' && !st.catchup ? st.runCatchup() : st.go(v) })
    ]
    const onFocus = () => { const st = useStore.getState(); if (st.view === 'board' && st.data) st.refresh(true) }
    window.addEventListener('focus', onFocus)
    return () => { offs.forEach((off) => off()); window.removeEventListener('focus', onFocus) }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); return st.setOverlay(st.overlay?.kind === 'palette' ? null : { kind: 'palette' }) }
      if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); return st.setOverlay({ kind: 'composer' }) }
      if (mod && e.key === ',') { e.preventDefault(); return st.go('settings') }
      if (mod && /^[1-9]$/.test(e.key)) { e.preventDefault(); return void st.selectBoard(Number(e.key) - 1) }
      if (e.key === 'Escape') {
        if (st.overlay) return st.setOverlay(null)
        if (isTyping(e.target)) return (e.target as HTMLElement).blur()
        if (st.open) return void st.openIssue(null)
        if (st.filter) return st.setFilter('')
        return
      }
      if (st.overlay || isTyping(e.target) || mod || e.altKey) return

      if (g.current && Date.now() - g.current < 900) {
        g.current = 0
        const to: Record<string, View> = { b: 'board', m: 'mine', c: 'catchup', r: 'rules', s: 'settings' }
        if (to[e.key]) { e.preventDefault(); return st.go(to[e.key]) }
      }
      if (e.key === 'g') { g.current = Date.now(); return }
      if (e.key === '?') return st.setOverlay({ kind: 'shortcuts' })
      if (e.key === 'n') { e.preventDefault(); return st.setOverlay({ kind: 'composer' }) }
      if (st.view === 'catchup') return catchupKeys(e)
      if (st.view !== 'board' && st.view !== 'mine') return

      const cols = st.view === 'board' ? grid(st.data, st.filter) : [st.mine]
      const flat = cols.flat()
      const cur = st.open ?? flat.find((i) => i.id === st.selectedId) ?? null
      const ci = cols.findIndex((c) => c.some((i) => i.id === st.selectedId))
      const ri = ci < 0 ? -1 : cols[ci].findIndex((i) => i.id === st.selectedId)
      const pick = (issue?: Issue) => {
        if (!issue) return
        st.select(issue.id)
        if (st.open) st.openIssue(issue)
        requestAnimationFrame(() => document.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
      }
      const sideways = (dir: 1 | -1) => {
        for (let c = ci + dir; c >= 0 && c < cols.length; c += dir) if (cols[c].length) return pick(cols[c][Math.min(Math.max(ri, 0), cols[c].length - 1)])
      }
      const k = e.key
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); return pick(ci < 0 ? flat[0] : cols[ci][Math.min(ri + 1, cols[ci].length - 1)]) }
      if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); return pick(ci < 0 ? flat[0] : cols[ci][Math.max(ri - 1, 0)]) }
      if (k === 'l' || k === 'ArrowRight') { e.preventDefault(); return ci < 0 ? pick(flat[0]) : sideways(1) }
      if (k === 'h' || k === 'ArrowLeft') { e.preventDefault(); return ci < 0 ? pick(flat[0]) : sideways(-1) }
      if (k === '/') { e.preventDefault(); return document.getElementById('filter')?.focus() }
      if (k === 'r') return void (st.view === 'board' ? st.refresh() : st.loadMine())
      if (!cur) return
      if (k === 'Enter') { e.preventDefault(); return void st.openIssue(st.open ? null : cur) }
      if (k === 'f') return void st.toggleFocus(cur)
      if (k === 't') { e.preventDefault(); return st.setOverlay({ kind: 'log', issue: cur }) }
      if (k === 'a') return void st.assign(cur)
      if (k === 'o') return void api.call('openExternal', cur.url)
      if (k === 'c') { e.preventDefault(); st.openIssue(cur).then(() => document.getElementById('comment')?.focus()); return }
      if (k === 'm' && st.data) { e.preventDefault(); return st.setOverlay({ kind: 'move', issue: cur }) }
      if ((k === ']' || k === '[') && st.data && st.view === 'board') {
        const idx = st.data.columns.findIndex((c) => c.id === cur.columnId)
        const next = st.data.columns[idx + (k === ']' ? 1 : -1)]
        if (next) st.move(cur, next.id)
      }
    }
    const catchupKeys = (e: KeyboardEvent) => {
      const st = useStore.getState()
      const list = st.catchup?.proposals ?? []
      const p = list[st.cursor]
      const k = e.key
      if (k === 'r') return void st.runCatchup()
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); st.setCursor(Math.min(st.cursor + 1, list.length - 1)) }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); st.setCursor(Math.max(st.cursor - 1, 0)) }
      else if (k === 'Y') return void st.fileAll()
      else if (!p) return
      else if (k === 'y' || k === 'Enter') { e.preventDefault(); st.decide(p.id, 'file').then(() => { const n = useStore.getState(); const next = n.catchup?.proposals.findIndex((x, i) => i > n.cursor && x.state === 'pending') ?? -1; if (next >= 0) n.setCursor(next) }) }
      else if (k === 'x') st.decide(p.id, 'void')
      else if (k === 'e') { e.preventDefault(); (document.querySelector('[data-current="true"] textarea, [data-current="true"] input') as HTMLElement | null)?.focus() }
      else return
      requestAnimationFrame(() => document.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!s.settings) return <div className="boot" />

  return (
    <div className="app">
      <Sidebar />
      <main className="stage">
        {s.view === 'board' && <BoardView />}
        {s.view === 'mine' && <MyWork />}
        {s.view === 'catchup' && <Catchup />}
        {s.view === 'rules' && <Rules />}
        {s.view === 'settings' && <SettingsView />}
      </main>
      {s.open && (s.view === 'board' || s.view === 'mine') && <IssuePanel />}
      <Tape />
      <Overlays />
      <div className="toasts" role="status" aria-live="polite">
        {s.toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}
      </div>
    </div>
  )
}
