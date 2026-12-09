import type { Board, BoardData, BoardList, Category, Column, Connection, Issue, IssueDetail, IssueDraft, User } from '@shared/types'
import { formatMinutes, http, TrackerError, type Tracker } from './tracker'

// Trello has no workflow states, so a list's category is read from its name
// and, failing that, its position on the board.
function categorize(names: string[]): Category[] {
  return names.map((n, i) => {
    const s = n.toLowerCase()
    if (/\b(done|complete|completed|shipped|released|closed|archive)\b/.test(s)) return 'done'
    if (/\b(doing|progress|review|qa|testing|wip|active|blocked)\b/.test(s)) return 'doing'
    if (/\b(to ?do|backlog|inbox|ideas|next|ready|icebox|up next)\b/.test(s)) return 'todo'
    return i === 0 ? 'todo' : i === names.length - 1 ? 'done' : 'doing'
  })
}

export class TrelloTracker implements Tracker {
  private meCache?: User
  private lists = new Map<string, Column[]>()

  constructor(private conn: Connection, private key: string, private token: string) {}

  private req<T>(path: string, method = 'GET', params: Record<string, string> = {}): Promise<T> {
    const q = new URLSearchParams({ ...params, key: this.key, token: this.token })
    return http<T>(`https://api.trello.com/1${path}?${q}`, { label: 'Trello', method, headers: { Accept: 'application/json' } })
  }

  async me(): Promise<User> {
    if (this.meCache) return this.meCache
    const m = await this.req<any>('/members/me', 'GET', { fields: 'fullName,username,avatarUrl' })
    return (this.meCache = { id: m.id, name: m.fullName || m.username, avatar: m.avatarUrl ? `${m.avatarUrl}/50.png` : undefined })
  }

  private toBoard = (b: any): Board => ({ id: b.id, connectionId: this.conn.id, provider: 'trello', name: b.name, kind: 'trello' })

  async listBoards(query?: string): Promise<BoardList> {
    const all = await this.req<any[]>('/members/me/boards', 'GET', { filter: 'open', fields: 'name' })
    const q = (query ?? '').toLowerCase()
    return { boards: all.map(this.toBoard).filter((b) => b.name.toLowerCase().includes(q)), more: false }
  }

  /** Accepts the short id from a board link as well as the full id. */
  async getBoard(boardId: string): Promise<Board> {
    return this.toBoard(await this.req<any>(`/boards/${encodeURIComponent(boardId)}`, 'GET', { fields: 'name' }))
  }

  private async columns(boardId: string, fresh = false): Promise<Column[]> {
    const hit = this.lists.get(boardId)
    if (hit && !fresh) return hit
    const lists = await this.req<any[]>(`/boards/${boardId}/lists`, 'GET', { filter: 'open', fields: 'name' })
    const cats = categorize(lists.map((l) => l.name))
    const cols = lists.map((l, i) => ({ id: l.id, name: l.name, category: cats[i] }))
    this.lists.set(boardId, cols)
    return cols
  }

  private toIssue(c: any, cols: Column[], boardId: string): Issue {
    const col = cols.find((x) => x.id === c.idList)
    const m = (c.members ?? [])[0]
    return {
      id: c.id,
      key: `#${c.idShort}`,
      connectionId: this.conn.id,
      boardId,
      title: c.name,
      columnId: c.idList,
      status: col?.name ?? '',
      category: col?.category ?? 'todo',
      type: 'Card',
      assignee: m ? { id: m.id, name: m.fullName || m.username } : undefined,
      labels: (c.labels ?? []).map((l: any) => l.name || l.color).filter(Boolean),
      url: c.shortUrl,
      updated: c.dateLastActivity ?? ''
    }
  }

  private cardFields = { fields: 'name,idList,idShort,labels,shortUrl,dateLastActivity,idBoard,desc', members: 'true', member_fields: 'fullName,username' }

  async loadBoard(boardId: string): Promise<BoardData> {
    const [board, cols, cards, me] = await Promise.all([
      this.req<any>(`/boards/${boardId}`, 'GET', { fields: 'name' }),
      this.columns(boardId, true),
      this.req<any[]>(`/boards/${boardId}/cards`, 'GET', this.cardFields),
      this.me()
    ])
    return {
      board: { id: boardId, connectionId: this.conn.id, provider: 'trello', name: board.name, kind: 'trello' },
      columns: cols,
      issues: cards.map((c) => this.toIssue(c, cols, boardId)).filter((i) => cols.some((c) => c.id === i.columnId)),
      issueTypes: ['Card'],
      me,
      canLogWork: false
    }
  }

  async myIssues(): Promise<Issue[]> {
    const cards = await this.req<any[]>('/members/me/cards', 'GET', { ...this.cardFields, filter: 'visible' })
    const out: Issue[] = []
    for (const c of cards) {
      const cols = await this.columns(c.idBoard).catch(() => [])
      const issue = this.toIssue(c, cols, c.idBoard)
      if (issue.category !== 'done') out.push(issue)
    }
    return out
  }

  async getIssue(issueId: string): Promise<IssueDetail> {
    const [c, actions] = await Promise.all([
      this.req<any>(`/cards/${issueId}`, 'GET', this.cardFields),
      this.req<any[]>(`/cards/${issueId}/actions`, 'GET', { filter: 'commentCard' })
    ])
    const cols = await this.columns(c.idBoard)
    return {
      ...this.toIssue(c, cols, c.idBoard),
      description: c.desc ?? '',
      comments: actions.map((a) => ({ id: a.id, author: a.memberCreator?.fullName ?? 'Someone', body: a.data?.text ?? '', created: a.date })).reverse()
    }
  }

  async move(issueId: string, _boardId: string, columnId: string): Promise<void> {
    await this.req(`/cards/${issueId}`, 'PUT', { idList: columnId, pos: 'top' })
  }

  async comment(issueId: string, body: string): Promise<void> {
    await this.req(`/cards/${issueId}/actions/comments`, 'POST', { text: body })
  }

  // Trello has no time tracking, so time goes on the record as a comment.
  async logWork(issueId: string, minutes: number, note: string): Promise<void> {
    await this.comment(issueId, `Logged ${formatMinutes(minutes)}${note ? `: ${note}` : ''}`)
  }

  async create(boardId: string, draft: IssueDraft): Promise<Issue> {
    const cols = await this.columns(boardId, true)
    const inCat = cols.filter((c) => c.category === (draft.startIn ?? 'todo'))
    const target = (draft.startIn === 'done' ? inCat[inCat.length - 1] : inCat[0]) ?? cols[0]
    if (!target) throw new TrackerError('This board has no open lists to put a card in.')
    const params: Record<string, string> = { idList: target.id, name: draft.title, desc: draft.description ?? '', pos: 'top' }
    if (draft.assignToMe) params.idMembers = (await this.me()).id
    const card = await this.req<any>('/cards', 'POST', params)
    if (draft.logMinutes) await this.logWork(card.id, draft.logMinutes, '')
    return this.toIssue({ ...card, members: draft.assignToMe ? [{ id: this.meCache!.id, fullName: this.meCache!.name }] : [] }, cols, boardId)
  }

  async update(issueId: string, patch: { title?: string; points?: number; assignToMe?: boolean }): Promise<void> {
    if (patch.points != null) throw new TrackerError("Trello cards don't have story points.")
    if (patch.title != null) await this.req(`/cards/${issueId}`, 'PUT', { name: patch.title })
    if (patch.assignToMe) {
      const me = await this.me()
      // Trello answers 400 when the member is already on the card, which is the outcome we wanted.
      await this.req(`/cards/${issueId}/idMembers`, 'POST', { value: me.id }).catch((e) => { if (!/already/i.test(e.message)) throw e })
    }
  }
}
