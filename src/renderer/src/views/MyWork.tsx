import { useStore } from '../store'
import { Card } from './BoardView'

export function MyWork() {
  const { mine, mineLoading, selectedId, select, openIssue, settings } = useStore()
  const f = settings?.focus
  const groups = [
    { name: 'In progress', items: mine.filter((i) => i.category === 'doing') },
    { name: 'Up next', items: mine.filter((i) => i.category === 'todo') }
  ]
  return (
    <section className="page">
      <header className="stage-head">
        <div>
          <h1>My work</h1>
          <p className="sub">Open issues assigned to you, across every connection.</p>
        </div>
      </header>
      <div className="page-body">
        {mineLoading && !mine.length && <p className="muted">Loading your issues…</p>}
        {!mineLoading && !mine.length && <p className="muted">Nothing is assigned to you right now. Press <kbd>n</kbd> to create an issue, or pick one up from a board.</p>}
        {groups.filter((g) => g.items.length).map((g) => (
          <div key={g.name} className="mine-group">
            <h2 className="group-head">{g.name} <span className="col-count">{g.items.length}</span></h2>
            <div className="mine-list">
              {g.items.map((issue) => (
                <Card key={`${issue.connectionId}:${issue.id}`} issue={issue} showStatus selected={issue.id === selectedId} focused={f?.issueId === issue.id && f.connectionId === issue.connectionId}
                  onClick={() => { select(issue.id); if (useStore.getState().open) openIssue(issue) }} onOpen={() => openIssue(issue)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
