import { useEffect, useRef, useState } from 'react'
import type { Proposal, Signal } from '@shared/types'
import { useStore } from '../store'
import { ago, api, fmtMinutes, parseDuration } from '../util'

const paper = { comment: 'canary', move: 'white', worklog: 'mint', create: 'pink' } as const
const signalName: Record<Signal['kind'], string> = { note: 'Note', commit: 'Commit', branch: 'Branch', session: 'Focus', filed: 'Filed' }

function heading(p: Proposal): string {
  if (p.kind === 'comment') return `Comment on ${p.issueKey}`
  if (p.kind === 'move') return `Move ${p.issueKey} to ${p.toColumn}`
  if (p.kind === 'worklog') return `Log time on ${p.issueKey}`
  return p.state === 'filed' && p.issueKey ? `Created ${p.issueKey}` : `New ${p.type ?? 'issue'}${p.startIn === 'done' ? ', already done' : p.startIn === 'doing' ? ', in progress' : ''}`
}

function Docket({ p, current, onSelect }: { p: Proposal; current: boolean; onSelect(): void }) {
  const { editProposal, decide } = useStore()
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useState(p.minutes ? fmtMinutes(p.minutes) : '')
  const locked = p.state === 'filed' || p.state === 'void' || busy
  const file = async () => { setBusy(true); await decide(p.id, 'file'); setBusy(false) }
  const blur = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.target as HTMLElement).blur() }

  return (
    <article className={`docket paper-${paper[p.kind]} is-${p.state}`} data-current={current} onClick={onSelect}>
      <div className="perf" aria-hidden />
      <header>
        <h3>{heading(p)}</h3>
        <span className="docket-src">{p.source === 'agent' ? 'Drafted by the agent' : 'From a rule'}</span>
      </header>
      {p.issueTitle && <p className="docket-issue">{p.issueTitle}</p>}
      {p.kind === 'create' && <input className="typed docket-title" value={p.title ?? ''} disabled={locked} onChange={(e) => editProposal(p.id, { title: e.target.value })} aria-label="Title" />}
      {(p.kind === 'comment' || p.kind === 'create') && (
        <textarea className="typed" rows={Math.min(8, Math.max(2, Math.ceil((p.body ?? '').length / 70)))} value={p.body ?? ''} disabled={locked} onKeyDown={blur}
          onChange={(e) => editProposal(p.id, { body: e.target.value })} aria-label={p.kind === 'comment' ? 'Comment' : 'Description'} />
      )}
      {(p.kind === 'worklog' || (p.kind === 'create' && p.minutes)) && (
        <label className="docket-field">Time
          <input className="typed" value={time} disabled={locked} onKeyDown={blur}
            onChange={(e) => { setTime(e.target.value); const m = parseDuration(e.target.value); if (m) editProposal(p.id, { minutes: m }) }} />
        </label>
      )}
      <p className="docket-reason"><span>Evidence</span>{p.reason}</p>
      {p.state === 'failed' && <p className="docket-error">Not filed. {p.error}</p>}
      {(p.state === 'pending' || p.state === 'failed') && (
        <footer>
          <button className="ink" disabled={busy} onClick={(e) => { e.stopPropagation(); file() }}>{busy ? 'Filing…' : p.state === 'failed' ? 'Try again' : 'File it'} <kbd>y</kbd></button>
          <button disabled={busy} onClick={(e) => { e.stopPropagation(); decide(p.id, 'void') }}>Void <kbd>x</kbd></button>
        </footer>
      )}
      {p.state === 'void' && <footer><button onClick={(e) => { e.stopPropagation(); decide(p.id, 'void') }}>Restore <kbd>x</kbd></button></footer>}
      {p.state === 'filed' && <span className="stamp filed" aria-label="Filed">Filed</span>}
      {p.state === 'void' && <span className="stamp void" aria-label="Void">Void</span>}
    </article>
  )
}

function Notepad() {
  const [text, setText] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { api.call('readNotepad').then(setText) }, [])
  const change = (v: string) => {
    setText(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => api.call('writeNotepad', v), 500)
  }
  return (
    <div className="notepad">
      <h2 className="group-head">Today's notes</h2>
      <textarea value={text ?? ''} disabled={text === null} onChange={(e) => change(e.target.value)} spellCheck={false}
        placeholder={'Jot as you go. One line per thing is plenty.\n\nhelped Mei debug the staging deploy, about 40m\nreviewed the audit export PR\nPLAT-202 fix is up, waiting on CI'} />
    </div>
  )
}

export function Catchup() {
  const { catchup, catchupRunning, catchupError, runCatchup, cursor, setCursor, settings, fileAll, go } = useStore()
  const list = catchup?.proposals ?? []
  const pending = list.filter((p) => p.state === 'pending').length
  const filed = list.filter((p) => p.state === 'filed').length
  const noAgent = settings?.ai.provider === 'none'

  return (
    <section className="page catchup">
      <header className="stage-head">
        <div>
          <h1>Catch-up</h1>
          <p className="sub">{catchup ? `${pending} to review, ${filed} filed` : 'What today left behind, drafted as updates for you to approve.'}</p>
        </div>
        <span className="grow" />
        {pending > 1 && <button onClick={fileAll}>File all {pending} <kbd>⇧Y</kbd></button>}
        <button className="primary" disabled={catchupRunning} onClick={() => runCatchup()}>{catchupRunning ? 'Reading the day…' : catchup ? 'Run again' : 'Catch up'} <kbd>r</kbd></button>
      </header>
      <div className="catchup-body">
        <div className="catchup-side">
          <Notepad />
          <h2 className="group-head">Evidence{catchup ? ` (${catchup.signals.length})` : ''}</h2>
          {!catchup && <p className="muted">Notes, commits and focus time from today show up here after a run.</p>}
          {catchup && !catchup.signals.length && <p className="muted">Nothing found today. Add a notes folder or some repositories in Settings, or write in the notepad above.</p>}
          <ul className="signals">
            {catchup?.signals.map((sig, i) => (
              <li key={i}>
                <span className={`sig sig-${sig.kind}`}>{signalName[sig.kind]}</span>
                <p>{sig.text.length > 160 ? `${sig.text.slice(0, 160)}…` : sig.text}</p>
                <span className="sig-meta">{sig.where}, {ago(sig.at)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="catchup-main">
          {catchupError && <div className="notice"><p>{catchupError}</p><button onClick={() => runCatchup()}>Try again</button></div>}
          {catchup?.agentError && <div className="notice"><p>The agent couldn't draft anything, so only rule-based dockets are shown. {catchup.agentError}</p></div>}
          {noAgent && <div className="notice quiet"><p>No agent is connected, so catch-up only applies rules (stale statuses, unlogged focus time). Connect one to have notes and commits turned into drafted updates.</p><button onClick={() => go('settings')}>Choose a provider</button></div>}
          {catchup?.summary && <p className="summary">{catchup.summary}</p>}
          {catchupRunning && <div className="reading"><span className="live-dot" />Reading notes, commits and the board…</div>}
          {!catchup && !catchupRunning && !catchupError && (
            <div className="empty">
              <h2>Nothing drafted yet</h2>
              <p>Run a catch-up and Docket reads today's notes, commits and focus time, then drafts the updates your board is missing. Nothing is sent until you file it.</p>
            </div>
          )}
          {catchup && !list.length && !catchupRunning && <div className="empty"><h2>The record matches the day</h2><p>Nothing to file. If something's missing, add a line to the notepad and run it again.</p></div>}
          <div className="dockets">
            {list.map((p, i) => <Docket key={p.id} p={p} current={i === cursor} onSelect={() => setCursor(i)} />)}
          </div>
        </div>
      </div>
    </section>
  )
}
