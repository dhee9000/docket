import type { Board, BoardData, BoardList, Category, Column, Comment, Connection, Issue, IssueDetail, IssueDraft, User } from '@shared/types'
import { formatMinutes, type Tracker } from './tracker'

// An in-memory tracker so the app is usable before any credentials exist.
// Nothing here leaves the machine, and it resets when the app restarts.

const me: User = { id: 'me', name: 'You' }
const others: User[] = [{ id: 'u1', name: 'Priya Raman' }, { id: 'u2', name: 'Tomás Ortega' }, { id: 'u3', name: 'Mei Lin' }]

const columns: Column[] = [
  { id: 'todo', name: 'To do', category: 'todo' },
  { id: 'doing', name: 'In progress', category: 'doing' },
  { id: 'review', name: 'In review', category: 'doing' },
  { id: 'done', name: 'Done', category: 'done' }
]

type Row = [string, string, string, User | undefined, number | undefined, string, string[], string]
const seed: Row[] = [
  ['Retry webhook deliveries with backoff', 'doing', 'Story', me, 5, 'High', ['reliability'], 'Deliveries that fail once are dropped today.\n\n## Done when\n- Failed deliveries retry 5 times with exponential backoff\n- Retries are visible in the delivery log'],
  ['Rate limiter returns 500 instead of 429', 'todo', 'Bug', me, 2, 'Highest', ['api'], '## What happens\nBursting past the limit returns a 500 with a stack trace.\n\n## What should happen\nA 429 with a `Retry-After` header.'],
  ['Migrate billing jobs to the new queue', 'todo', 'Story', me, 8, 'Medium', ['billing'], 'Move the three nightly billing jobs off cron and onto the queue.'],
  ['Audit log export as CSV', 'review', 'Story', me, 3, 'Medium', ['compliance'], 'Admins need to download the audit log for a date range.'],
  ['Flaky test: session expiry', 'todo', 'Bug', undefined, 1, 'Low', ['tests'], 'Fails roughly one run in twenty on CI.'],
  ['Dashboard query takes 9s on large tenants', 'doing', 'Bug', others[0], 5, 'High', ['performance'], 'p95 for the usage dashboard is over nine seconds for tenants with more than 2M events.'],
  ['SSO: support IdP-initiated login', 'todo', 'Story', others[1], 8, 'Medium', ['auth'], ''],
  ['Spike: evaluate columnar store for events', 'review', 'Task', others[2], 3, 'Low', ['spike'], '## Question\nWould a columnar store fix dashboard latency without a rewrite?'],
  ['Rotate signing keys without downtime', 'todo', 'Story', others[0], 5, 'High', ['security'], ''],
  ['Add request IDs to all error responses', 'done', 'Story', me, 2, 'Medium', ['api'], ''],
  ['Upgrade Postgres driver', 'done', 'Task', others[1], 1, 'Low', [], ''],
  ['Onboarding email links to the wrong region', 'done', 'Bug', me, 1, 'High', [], ''],
  ['Paginate the members endpoint', 'todo', 'Story', undefined, 3, 'Medium', ['api'], ''],
  ['Document the webhook signature scheme', 'doing', 'Task', others[2], 2, 'Low', ['docs'], '']
]

export class DemoTracker implements Tracker {
  private issues: (Issue & { description: string; comments: Comment[]; logged: number })[] = []
  private next = 215

  constructor(private conn: Connection) {
    seed.forEach(([title, col, type, assignee, points, priority, labels, description], i) => {
      const key = `PLAT-${201 + i}`
      this.issues.push({
        id: key, key, connectionId: conn.id, boardId: 'platform', title, columnId: col,
        status: columns.find((c) => c.id === col)!.name, category: columns.find((c) => c.id === col)!.category,
        type, assignee, priority, points, labels, url: `https://example.atlassian.net/browse/${key}`,
        updated: new Date(Date.now() - i * 5.3e6).toISOString(), description, logged: 0,
        comments: i === 0 ? [{ id: 'c1', author: 'Priya Raman', body: 'Can we cap total retry time at an hour? Partners complained about day-old events last quarter.', created: new Date(Date.now() - 8.2e7).toISOString() }] : []
      })
    })
  }

  private find(id: string) {
    const i = this.issues.find((x) => x.id === id)
    if (!i) throw new Error(`${id} isn't in the demo workspace.`)
    return i
  }
  private strip = ({ description, comments, logged, ...i }: (typeof this.issues)[number]): Issue => i

  async me() { return me }
  async getBoard(): Promise<Board> {
    return { id: 'platform', connectionId: this.conn.id, provider: 'demo', name: 'Platform', kind: 'scrum', projectKey: 'PLAT' }
  }
  async listBoards(query = ''): Promise<BoardList> {
    const b = await this.getBoard()
    return { boards: b.name.toLowerCase().includes(query.toLowerCase()) ? [b] : [], more: false }
  }
  async loadBoard(): Promise<BoardData> {
    return {
      board: await this.getBoard(), columns, issues: this.issues.map(this.strip),
      sprint: { id: 's42', name: 'Sprint 42', endDate: new Date(Date.now() + 4 * 864e5).toISOString() },
      issueTypes: ['Story', 'Bug', 'Task'], me, canLogWork: true
    }
  }
  async myIssues() { return this.issues.filter((i) => i.assignee?.id === 'me' && i.category !== 'done').map(this.strip) }
  async getIssue(id: string): Promise<IssueDetail> {
    const { logged, ...i } = this.find(id)
    return { ...i, comments: [...i.comments], loggedSeconds: logged * 60 }
  }
  async move(id: string, _b: string, columnId: string) {
    const i = this.find(id)
    const col = columns.find((c) => c.id === columnId)!
    Object.assign(i, { columnId, status: col.name, category: col.category, updated: new Date().toISOString() })
  }
  async comment(id: string, body: string) {
    this.find(id).comments.push({ id: String(Math.random()), author: 'You', body, created: new Date().toISOString() })
  }
  async logWork(id: string, minutes: number, note: string) {
    const i = this.find(id)
    i.logged += minutes
    if (note) await this.comment(id, `Logged ${formatMinutes(minutes)}: ${note}`)
  }
  async create(_b: string, d: IssueDraft): Promise<Issue> {
    const key = `PLAT-${this.next++}`
    const cat: Category = d.startIn ?? 'todo'
    const col = cat === 'done' ? columns[3] : cat === 'doing' ? columns[1] : columns[0]
    const issue = {
      id: key, key, connectionId: this.conn.id, boardId: 'platform', title: d.title, columnId: col.id, status: col.name, category: col.category,
      type: d.type ?? 'Task', assignee: d.assignToMe ? me : undefined, points: d.points, labels: d.labels ?? [],
      url: `https://example.atlassian.net/browse/${key}`, updated: new Date().toISOString(), description: d.description ?? '', comments: [], logged: d.logMinutes ?? 0
    }
    this.issues.unshift(issue)
    return this.strip(issue)
  }
  async update(id: string, patch: { title?: string; points?: number; assignToMe?: boolean }) {
    const i = this.find(id)
    if (patch.title != null) i.title = patch.title
    if (patch.points != null) i.points = patch.points
    if (patch.assignToMe) i.assignee = me
  }
}
