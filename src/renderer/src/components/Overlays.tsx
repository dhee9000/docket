import { useEffect, useMemo, useRef, useState } from 'react'
import { parseBoardLink } from '@shared/links'
import type { Category, Issue, Template } from '@shared/types'
import { useStore } from '../store'
import { api, fmtMinutes, parseDuration } from '../util'

export const SHORTCUTS: [string, [string, string][]][] = [
  ['Anywhere', [['⌘K', 'Commands and search'], ['⌘1 … ⌘9', 'Switch board'], ['n', 'New issue'], ['g m', 'My work'], ['g c', 'Catch-up'], ['g r', 'Templates and rules'], ['⌘,', 'Settings'], ['?', 'This list']]],
  ['On a board', [['h j k l', 'Move the selection'], ['↵', 'Open or close details'], ['[  ]', 'Move the issue left or right'], ['m', 'Move to a column'], ['f', 'Start or stop focus'], ['t', 'Log time'], ['c', 'Comment'], ['a', 'Assign to me'], ['o', 'Open in the browser'], ['/', 'Filter'], ['r', 'Refresh']]],
  ['In catch-up', [['j k', 'Next or previous docket'], ['y', 'File it'], ['x', 'Void it'], ['e', 'Edit the text'], ['⇧Y', 'File everything pending'], ['r', 'Run again']]]
]

function Modal({ children, label, className = '' }: { children: React.ReactNode; label: string; className?: string }) {
  const close = () => useStore.getState().setOverlay(null)
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  )
}

function Palette() {
  const s = useStore()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const current = s.open ?? s.data?.issues.find((i) => i.id === s.selectedId) ?? null

  const items = useMemo(() => {
    const out: { label: string; hint?: string; run(): void }[] = []
    const text = q.trim()
    // A pasted board link means one thing; don't bury it under fuzzy matches.
    const link = parseBoardLink(text)
    if (link) return [{ label: `Open this ${link.provider === 'trello' ? 'Trello' : 'Jira'} board`, hint: '↵', run: () => { s.openBoardLink(text) } }]
    if (current) {
      out.push({ label: `Focus on ${current.key}`, hint: 'f', run: () => s.toggleFocus(current) })
      out.push({ label: `Log time on ${current.key}`, hint: 't', run: () => s.setOverlay({ kind: 'log', issue: current }) })
      out.push({ label: `Move ${current.key}`, hint: 'm', run: () => s.setOverlay({ kind: 'move', issue: current }) })
    }
    out.push({ label: 'Catch up on today', hint: 'g c', run: () => s.runCatchup() })
    for (const t of s.settings?.templates ?? []) out.push({ label: `New issue: ${t.name}`, run: () => s.setOverlay({ kind: 'composer', templateId: t.id }) })
    s.settings?.boards.forEach((b, i) => out.push({ label: `Go to ${b.name}`, hint: i < 9 ? `⌘${i + 1}` : undefined, run: () => s.selectBoard(i) }))
    out.push({ label: 'Go to My work', hint: 'g m', run: () => s.go('mine') }, { label: 'Go to Templates and rules', hint: 'g r', run: () => s.go('rules') }, { label: 'Go to Settings', hint: '⌘,', run: () => s.go('settings') })
    if (s.settings?.focus) out.push({ label: 'Stop focus', run: () => s.stopFocus(true) })
    out.push({ label: 'Show keyboard shortcuts', hint: '?', run: () => s.setOverlay({ kind: 'shortcuts' }) })
    const lower = text.toLowerCase()
    const matched = out.filter((i) => i.label.toLowerCase().includes(lower))
    if (text) {
      for (const i of (s.data?.issues ?? []).filter((i) => `${i.key} ${i.title}`.toLowerCase().includes(lower)).slice(0, 8)) {
        matched.push({ label: `${i.key}  ${i.title}`, hint: i.status, run: () => { s.setOverlay(null); s.openIssue(i) } })
      }
      // Asking only makes sense once there's something to ask; put it last so Enter on a match still wins.
      if (text.length > 8) matched.push({ label: `Ask the agent: "${text}"`, hint: s.settings?.ai.provider === 'none' ? 'needs a provider' : 'drafts dockets', run: () => s.runCatchup(text) })
    }
    return matched
  }, [q, s.data, s.settings, current?.id])

  useEffect(() => setIdx(0), [q])
  const pick = (i: number) => { const it = items[i]; if (!it) return; s.setOverlay(null); it.run() }

  return (
    <Modal label="Commands" className="palette">
      <input autoFocus placeholder="Search, run a command, paste a board link, or ask for an update" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, items.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)) }
          else if (e.key === 'Enter') { e.preventDefault(); pick(idx) }
        }} />
      <ul role="listbox">
        {items.map((it, i) => (
          <li key={i} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => pick(i)} ref={(el) => { if (i === idx) el?.scrollIntoView({ block: 'nearest' }) }}>
            <span>{it.label}</span>{it.hint && <kbd>{it.hint}</kbd>}
          </li>
        ))}
        {!items.length && <li className="none">Nothing matches. Keep typing to ask the agent instead.</li>}
      </ul>
    </Modal>
  )
}

function Composer({ templateId }: { templateId?: string }) {
  const { settings, data, createIssue, setOverlay, toast } = useStore()
  const templates = settings?.templates ?? []
  const [tpl, setTpl] = useState<Template | undefined>(templates.find((t) => t.id === templateId) ?? templates[0])
  const [title, setTitle] = useState(tpl?.titlePrefix ?? '')
  const [body, setBody] = useState(tpl?.body ?? '')
  const [type, setType] = useState(tpl?.type ?? 'Task')
  const [points, setPoints] = useState(tpl?.points != null ? String(tpl.points) : '')
  const [startIn, setStartIn] = useState<Category>(tpl?.startIn ?? 'todo')
  const [time, setTime] = useState('')
  const [busy, setBusy] = useState<'' | 'create' | 'polish'>('')
  const types = data?.issueTypes.length ? data.issueTypes : ['Task']
  const hasAi = settings?.ai.provider !== 'none'

  const use = (t: Template) => {
    // Switching template keeps what was typed and swaps only the untouched defaults.
    setTitle((cur) => (cur === (tpl?.titlePrefix ?? '') ? t.titlePrefix : cur))
    setBody((cur) => (cur === (tpl?.body ?? '') ? t.body : cur))
    setTpl(t); setType(t.type); setPoints(t.points != null ? String(t.points) : ''); setStartIn(t.startIn)
  }
  const minutes = parseDuration(time)
  const submit = async () => {
    if (!title.trim() || busy) return
    if (time.trim() && minutes == null) return toast('Write time like 45m or 1h 30m.', 'warn')
    setBusy('create')
    const ok = await createIssue({
      title: title.trim(), description: body.trim(), type: types.find((t) => t.toLowerCase() === type.toLowerCase()) ?? types[0], labels: tpl?.labels ?? [],
      points: points.trim() ? Number(points) : undefined, assignToMe: tpl?.assignToMe ?? true, addToSprint: tpl?.addToSprint ?? true, startIn, logMinutes: minutes ?? undefined
    })
    setBusy('')
    if (ok) setOverlay(null)
  }
  const polish = async () => {
    if (!title.trim() || busy) return
    setBusy('polish')
    try {
      const out = await api.call('polish', `${title}\n${body === tpl?.body ? '' : body}`.trim(), tpl ?? null)
      setTitle(out.title); if (out.description) setBody(out.description)
    } catch (e: any) { toast(e.message, 'warn') }
    setBusy('')
  }

  return (
    <Modal label="New issue" className="slip paper-canary">
      <div className="perf" aria-hidden />
      <div className="slip-head">
        <span className="slip-kind">New issue on {data?.board.name ?? 'this board'}</span>
        <div className="tabs" role="tablist">
          {templates.map((t) => <button key={t.id} role="tab" aria-selected={tpl?.id === t.id} onClick={() => use(t)}>{t.name}</button>)}
        </div>
      </div>
      <div onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() } }}>
        <input autoFocus className="slip-title" placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); submit() } }} />
        <textarea className="slip-body" rows={7} placeholder="Details" value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="slip-fields">
          <label>Type<select value={types.find((t) => t.toLowerCase() === type.toLowerCase()) ?? types[0]} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Starts in<select value={startIn} onChange={(e) => setStartIn(e.target.value as Category)}><option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option></select></label>
          <label>Points<input value={points} onChange={(e) => setPoints(e.target.value.replace(/[^\d.]/g, ''))} placeholder="none" inputMode="decimal" /></label>
          <label>Time spent<input value={time} onChange={(e) => setTime(e.target.value)} placeholder="none" /></label>
        </div>
      </div>
      <div className="slip-foot">
        <span className="hint">{tpl?.assignToMe ? 'Assigned to you' : 'Unassigned'}{tpl?.addToSprint && data?.sprint ? `, added to ${data.sprint.name}` : ''}{tpl?.labels.length ? `, labelled ${tpl.labels.join(', ')}` : ''}</span>
        <span className="grow" />
        {hasAi && <button onClick={polish} disabled={!title.trim() || !!busy}>{busy === 'polish' ? 'Polishing…' : 'Polish'}</button>}
        <button className="ink" onClick={submit} disabled={!title.trim() || !!busy}>{busy === 'create' ? 'Creating…' : 'Create issue'} <kbd>↵</kbd></button>
      </div>
    </Modal>
  )
}

function LogTime({ issue }: { issue: Issue }) {
  const { log, setOverlay, data } = useStore()
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const minutes = parseDuration(time)
  const submit = async () => {
    if (!minutes || busy) return
    setBusy(true)
    if (await log(issue, minutes, note.trim())) setOverlay(null)
    setBusy(false)
  }
  return (
    <Modal label="Log time" className="small-modal">
      <h2>Log time on <span className="key">{issue.key}</span></h2>
      <p className="muted clip">{issue.title}</p>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input autoFocus placeholder="45m, 1h 30m, 2h" value={time} onChange={(e) => setTime(e.target.value)} />
        <input placeholder="What was it spent on? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {data && !data.canLogWork && <p className="hint">This tracker has no time tracking, so the time is added as a comment.</p>}
        <div className="row">
          <span className="hint">{time.trim() && minutes == null ? 'Write time like 45m or 1h 30m.' : minutes ? `That's ${fmtMinutes(minutes)}.` : ''}</span>
          <span className="grow" />
          <button type="submit" className="primary" disabled={!minutes || busy}>{busy ? 'Logging…' : 'Log time'} <kbd>↵</kbd></button>
        </div>
      </form>
    </Modal>
  )
}

function MoveMenu({ issue }: { issue: Issue }) {
  const { data, move, setOverlay } = useStore()
  const cols = data?.columns ?? []
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const go = (i: number) => { const c = cols[i]; if (!c) return; setOverlay(null); move(issue, c.id) }
  return (
    <Modal label="Move issue" className="small-modal">
      <div ref={ref} tabIndex={-1} className="no-outline" onKeyDown={(e) => { if (/^[1-9]$/.test(e.key)) { e.preventDefault(); go(Number(e.key) - 1) } }}>
        <h2>Move <span className="key">{issue.key}</span> to</h2>
        {!cols.length && <p className="muted">Open this issue from its board to move it.</p>}
        <ul className="choices">
          {cols.map((c, i) => (
            <li key={c.id}><button disabled={c.id === issue.columnId} onClick={() => go(i)}><kbd>{i + 1}</kbd>{c.name}{c.id === issue.columnId && <span className="hint">it's here now</span>}</button></li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}

function Shortcuts() {
  return (
    <Modal label="Keyboard shortcuts" className="shortcuts">
      <h2>Keyboard shortcuts</h2>
      <div className="shortcut-cols">
        {SHORTCUTS.map(([group, rows]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>{rows.map(([k, what]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}

export function Overlays() {
  const overlay = useStore((s) => s.overlay)
  if (!overlay) return null
  if (overlay.kind === 'palette') return <Palette />
  if (overlay.kind === 'composer') return <Composer templateId={overlay.templateId} />
  if (overlay.kind === 'log') return <LogTime issue={overlay.issue} />
  if (overlay.kind === 'move') return <MoveMenu issue={overlay.issue} />
  return <Shortcuts />
}
