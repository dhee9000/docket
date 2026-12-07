import { useState } from 'react'
import { useStore } from '../store'
import { ago, api, fmtMinutes } from '../util'
import { Markdown } from './Markdown'

export function IssuePanel() {
  const { open, detail, data, settings, openIssue, comment, toggleFocus, setOverlay, assign, move } = useStore()
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  if (!open) return null
  const issue = detail ?? open
  const focused = settings?.focus?.issueId === issue.id && settings.focus.connectionId === issue.connectionId
  const cols = data && issue.boardId === data.board.id ? data.columns : []

  const send = async () => {
    if (!draft.trim() || sending) return
    setSending(true)
    if (await comment(issue, draft.trim())) setDraft('')
    setSending(false)
  }

  return (
    <aside className="panel" aria-label={`${issue.key} details`}>
      <header className="panel-head">
        <button className="key link" onClick={() => api.call('openExternal', issue.url)} title="Open in the browser (o)">{issue.key}</button>
        <span className="type">{issue.type}</span>
        <span className="grow" />
        <button className="ghost small" onClick={() => openIssue(null)} aria-label="Close details">Close <kbd>esc</kbd></button>
      </header>
      <div className="panel-scroll">
        <h2 className="panel-title">{issue.title}</h2>
        <div className="panel-actions">
          <button className={focused ? 'primary' : ''} onClick={() => toggleFocus(issue)}>{focused ? 'Stop focus' : 'Focus'} <kbd>f</kbd></button>
          <button onClick={() => setOverlay({ kind: 'log', issue })}>Log time <kbd>t</kbd></button>
          {!issue.assignee && <button onClick={() => assign(issue)}>Assign to me <kbd>a</kbd></button>}
        </div>
        <dl className="facts">
          <dt>Status</dt>
          <dd>
            {cols.length ? (
              <select value={issue.columnId} onChange={(e) => move(issue, e.target.value)} aria-label="Status">
                {cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            ) : issue.status}
          </dd>
          <dt>Assignee</dt><dd>{issue.assignee?.name ?? 'Unassigned'}</dd>
          {issue.points != null && <><dt>Points</dt><dd>{issue.points}</dd></>}
          {issue.priority && <><dt>Priority</dt><dd>{issue.priority}</dd></>}
          {!!detail?.loggedSeconds && <><dt>Logged</dt><dd>{fmtMinutes(detail.loggedSeconds / 60)}</dd></>}
          {issue.labels.length > 0 && <><dt>Labels</dt><dd>{issue.labels.join(', ')}</dd></>}
        </dl>
        {!detail ? <p className="muted">Loading the rest…</p> : (
          <>
            {detail.description ? <Markdown text={detail.description} /> : <p className="muted">No description.</p>}
            <h3 className="panel-sub">Comments</h3>
            {!detail.comments.length && <p className="muted">No comments yet.</p>}
            {detail.comments.map((c) => (
              <div key={c.id} className="comment">
                <div className="comment-meta"><strong>{c.author}</strong><span>{ago(c.created)}</span></div>
                <Markdown text={c.body} />
              </div>
            ))}
          </>
        )}
      </div>
      <div className="composer-inline">
        <textarea id="comment" rows={3} placeholder="Write a progress note" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } }} />
        <div className="row">
          <span className="hint">Markdown works</span>
          <span className="grow" />
          <button className="primary" disabled={!draft.trim() || sending} onClick={send}>{sending ? 'Sending…' : 'Comment'} <kbd>⌘↵</kbd></button>
        </div>
      </div>
    </aside>
  )
}
