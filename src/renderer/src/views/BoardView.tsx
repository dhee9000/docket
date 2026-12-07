import type { Issue } from '@shared/types'
import { grid } from '../App'
import { useStore } from '../store'
import { initials, tone } from '../util'

export function Card({ issue, selected, focused, onClick, onOpen, showStatus }: { issue: Issue; selected: boolean; focused: boolean; onClick(): void; onOpen(): void; showStatus?: boolean }) {
  return (
    <article className="card" data-selected={selected} data-focused={focused} onClick={onClick} onDoubleClick={onOpen}>
      <header>
        <span className="key">{issue.key}</span>
        <span className="type">{issue.type}</span>
        {focused && <span className="live-dot" title="You're focused on this" />}
      </header>
      <h3>{issue.title}</h3>
      <footer>
        {showStatus && <span className="tag">{issue.status}</span>}
        {issue.labels.slice(0, 2).map((l) => <span key={l} className="tag">{l}</span>)}
        <span className="grow" />
        {issue.points != null && <span className="points" title="Story points">{issue.points}</span>}
        {issue.assignee ? <span className="avatar" title={issue.assignee.name}>{initials(issue.assignee.name)}</span> : <span className="avatar none" title="Unassigned" />}
      </footer>
    </article>
  )
}

export function BoardView() {
  const { data, loading, error, filter, setFilter, selectedId, select, openIssue, settings, refresh, boardIdx, setOverlay } = useStore()
  const pinned = settings?.boards[boardIdx]
  const cols = grid(data, filter)
  const days = data?.sprint?.endDate ? Math.ceil((Date.parse(data.sprint.endDate) - Date.now()) / 864e5) : null
  const f = settings?.focus

  return (
    <section className="board">
      <header className="stage-head">
        <div>
          <h1>{data?.board.name ?? pinned?.name ?? 'Board'}</h1>
          {data?.sprint && <p className="sub">{data.sprint.name}{days != null && (days > 0 ? `, ${days} day${days === 1 ? '' : 's'} left` : days === 0 ? ', ends today' : ', overdue')}</p>}
        </div>
        <span className="grow" />
        <button className={`chip ${filter === '@me' ? 'on' : ''}`} onClick={() => setFilter(filter === '@me' ? '' : '@me')}>Mine</button>
        <input id="filter" className="filter" placeholder="Filter  /" value={filter === '@me' ? '' : filter} onChange={(e) => setFilter(e.target.value)} spellCheck={false} />
        <button className="primary" onClick={() => setOverlay({ kind: 'composer' })}>New issue <kbd>n</kbd></button>
      </header>

      {error && (
        <div className="notice">
          <p>{error}</p>
          <button onClick={() => refresh()}>Try again</button>
        </div>
      )}
      {loading && !data && <div className="columns skeleton">{[0, 1, 2, 3].map((i) => <div key={i} className="column"><div className="ghost-card" /><div className="ghost-card" /><div className="ghost-card short" /></div>)}</div>}

      {data && (
        <div className="columns" style={{ gridTemplateColumns: `repeat(${data.columns.length}, minmax(232px, 1fr))` }}>
          {data.columns.map((col, ci) => (
            <div key={col.id} className={`column tone-${tone(col, data.columns)}`}>
              <header className="col-head">
                <span className="swatch" aria-hidden />
                <h2>{col.name}</h2>
                <span className="col-count">{cols[ci].length}</span>
              </header>
              <div className="col-body">
                {cols[ci].map((issue) => (
                  <Card key={issue.id} issue={issue} selected={issue.id === selectedId} focused={f?.issueId === issue.id && f.connectionId === issue.connectionId}
                    onClick={() => { select(issue.id); if (useStore.getState().open) openIssue(issue) }} onOpen={() => openIssue(issue)} />
                ))}
                {!cols[ci].length && <p className="col-empty">{filter ? 'Nothing matches the filter.' : 'Empty.'}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
