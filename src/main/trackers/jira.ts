import type { Board, BoardData, BoardList, Category, Column, Connection, Issue, IssueDetail, IssueDraft, Sprint, User } from '@shared/types'
import { fromAdf, toAdf } from './adf'
import { http, TrackerError, type Tracker } from './tracker'

interface BoardMeta {
  board: Board
  columns: (Column & { statusIds: string[] })[]
  pointsField?: string
  sprint?: Sprint
  issueTypes: string[]
  at: number
}

const catOf = (key?: string): Category => (key === 'done' ? 'done' : key === 'indeterminate' ? 'doing' : 'todo')

export class JiraTracker implements Tracker {
  private auth: string
  private base: string
  private meCache?: User
  private statusCats?: Map<string, Category>
  private meta = new Map<string, BoardMeta>()

  constructor(private conn: Connection, token: string) {
    this.base = (conn.site ?? '').replace(/\/+$/, '')
    this.auth = 'Basic ' + Buffer.from(`${conn.email}:${token}`).toString('base64')
  }

  private req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    return http<T>(this.base + path, {
      label: 'Jira',
      method,
      headers: { Authorization: this.auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
  }

  async me(): Promise<User> {
    if (this.meCache) return this.meCache
    const m = await this.req<any>('/rest/api/3/myself')
    return (this.meCache = { id: m.accountId, name: m.displayName, avatar: m.avatarUrls?.['48x48'] })
  }

  // A large site has thousands of boards, so list the first few hundred and let Jira search the rest by name.
  async listBoards(query?: string): Promise<BoardList> {
    const boards: Board[] = []
    const name = query ? `&name=${encodeURIComponent(query)}` : ''
    let start = 0
    for (;;) {
      const page = await this.req<any>(`/rest/agile/1.0/board?maxResults=50&startAt=${start}${name}`)
      const values: any[] = page.values ?? []
      for (const b of values) boards.push(this.toBoard(b))
      // Jira may return fewer than asked for, so step by what actually came back.
      start += values.length
      if (page.isLast || !values.length) return { boards, more: false }
      if (boards.length >= 300) return { boards, more: true }
    }
  }

  async getBoard(boardId: string): Promise<Board> {
    return this.toBoard(await this.req<any>(`/rest/agile/1.0/board/${encodeURIComponent(boardId)}`))
  }

  private toBoard(b: any): Board {
    return { id: String(b.id), connectionId: this.conn.id, provider: 'jira', name: b.name, kind: b.type === 'scrum' ? 'scrum' : 'kanban', projectKey: b.location?.projectKey }
  }

  private async statuses(): Promise<Map<string, Category>> {
    if (this.statusCats) return this.statusCats
    const all = await this.req<any[]>('/rest/api/3/status').catch(() => [])
    return (this.statusCats = new Map(all.map((s) => [String(s.id), catOf(s.statusCategory?.key)])))
  }

  private async boardMeta(boardId: string, fresh = false): Promise<BoardMeta> {
    const hit = this.meta.get(boardId)
    if (hit && !fresh && Date.now() - hit.at < 5 * 60_000) return hit
    const [raw, config, cats] = await Promise.all([
      this.req<any>(`/rest/agile/1.0/board/${boardId}`),
      this.req<any>(`/rest/agile/1.0/board/${boardId}/configuration`),
      this.statuses()
    ])
    const board = this.toBoard(raw)
    const cols: any[] = (config.columnConfig?.columns ?? []).filter((c: any) => (c.statuses ?? []).length)
    const columns = cols.map((c, i) => {
      const statusIds: string[] = c.statuses.map((s: any) => String(s.id))
      const known = statusIds.map((id) => cats.get(id)).filter(Boolean) as Category[]
      // Trust Jira's status categories; fall back to position when the lookup is unavailable.
      const category: Category = known.length
        ? known.includes('doing') ? 'doing' : known.every((k) => k === 'done') ? 'done' : known.includes('todo') ? 'todo' : 'doing'
        : i === 0 ? 'todo' : i === cols.length - 1 ? 'done' : 'doing'
      return { id: String(i), name: c.name as string, category, statusIds }
    })
    let sprint: Sprint | undefined
    if (board.kind === 'scrum') {
      const s = await this.req<any>(`/rest/agile/1.0/board/${boardId}/sprint?state=active`).catch(() => null)
      const a = s?.values?.[0]
      if (a) sprint = { id: String(a.id), name: a.name, endDate: a.endDate }
    }
    let issueTypes: string[] = []
    if (board.projectKey) {
      const t = await this.req<any>(`/rest/api/3/issue/createmeta/${board.projectKey}/issuetypes`).catch(() => null)
      issueTypes = (t?.issueTypes ?? t?.values ?? []).filter((x: any) => !x.subtask).map((x: any) => x.name)
    }
    const m: BoardMeta = { board, columns, pointsField: config.estimation?.field?.fieldId, sprint, issueTypes, at: Date.now() }
    this.meta.set(boardId, m)
    return m
  }

  private fields(m?: BoardMeta): string {
    return ['summary', 'status', 'assignee', 'issuetype', 'priority', 'labels', 'updated', 'parent', m?.pointsField].filter(Boolean).join(',')
  }

  private toIssue(raw: any, m?: BoardMeta): Issue {
    const f = raw.fields ?? {}
    const statusId = String(f.status?.id ?? '')
    const col = m?.columns.find((c) => c.statusIds.includes(statusId))
    const pts = m?.pointsField ? f[m.pointsField] : undefined
    return {
      id: raw.key,
      key: raw.key,
      connectionId: this.conn.id,
      boardId: m?.board.id,
      title: f.summary ?? '',
      columnId: col?.id,
      status: f.status?.name ?? '',
      category: catOf(f.status?.statusCategory?.key),
      type: f.issuetype?.name ?? 'Task',
      assignee: f.assignee ? { id: f.assignee.accountId, name: f.assignee.displayName, avatar: f.assignee.avatarUrls?.['48x48'] } : undefined,
      priority: f.priority?.name,
      points: typeof pts === 'number' ? pts : undefined,
      labels: f.labels ?? [],
      url: `${this.base}/browse/${raw.key}`,
      updated: f.updated ?? '',
      parentKey: f.parent?.key
    }
  }

  async loadBoard(boardId: string): Promise<BoardData> {
    const m = await this.boardMeta(boardId, true)
    const me = await this.me()
    const path = m.sprint
      ? `/rest/agile/1.0/board/${boardId}/sprint/${m.sprint.id}/issue`
      : `/rest/agile/1.0/board/${boardId}/issue`
    // Boards without a sprint would otherwise return years of finished work.
    const jql = m.sprint ? '' : `&jql=${encodeURIComponent('statusCategory != Done OR updated >= -14d ORDER BY updated DESC')}`
    const issues: Issue[] = []
    for (let start = 0; start < 400; ) {
      const page = await this.req<any>(`${path}?maxResults=100&startAt=${start}&fields=${this.fields(m)}${jql}`)
      const got: any[] = page.issues ?? []
      for (const i of got) issues.push(this.toIssue(i, m))
      // Jira may return fewer than asked for, so step by what actually came back.
      start += got.length
      if (!got.length || start >= (page.total ?? 0)) break
    }
    return {
      board: m.board,
      columns: m.columns.map(({ statusIds, ...c }) => c),
      issues: issues.filter((i) => i.columnId !== undefined),
      sprint: m.sprint,
      issueTypes: m.issueTypes,
      me,
      canLogWork: true
    }
  }

  async myIssues(): Promise<Issue[]> {
    const res = await this.req<any>('/rest/api/3/search/jql', 'POST', {
      jql: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
      fields: this.fields().split(','),
      maxResults: 100
    })
    return (res.issues ?? []).map((i: any) => this.toIssue(i))
  }

  async getIssue(issueId: string, boardId?: string): Promise<IssueDetail> {
    const m = boardId ? await this.boardMeta(boardId) : undefined
    const raw = await this.req<any>(`/rest/api/3/issue/${issueId}?fields=${this.fields(m)},description,comment,timetracking`)
    const f = raw.fields ?? {}
    return {
      ...this.toIssue(raw, m),
      description: fromAdf(f.description),
      comments: (f.comment?.comments ?? []).map((c: any) => ({ id: c.id, author: c.author?.displayName ?? 'Someone', body: fromAdf(c.body), created: c.created })),
      loggedSeconds: f.timetracking?.timeSpentSeconds
    }
  }

  async move(issueId: string, boardId: string, columnId: string): Promise<void> {
    const m = await this.boardMeta(boardId)
    const col = m.columns.find((c) => c.id === columnId)
    if (!col) throw new TrackerError('That column no longer exists on the board. Refresh and try again.')
    const res = await this.req<any>(`/rest/api/3/issue/${issueId}/transitions`)
    const t = (res.transitions ?? []).find((x: any) => col.statusIds.includes(String(x.to?.id)))
    if (!t) {
      const allowed = (res.transitions ?? []).map((x: any) => x.to?.name).filter(Boolean).join(', ')
      throw new TrackerError(`The workflow doesn't allow moving ${issueId} to ${col.name} from here. It can go to: ${allowed || 'nowhere'}.`)
    }
    await this.req(`/rest/api/3/issue/${issueId}/transitions`, 'POST', { transition: { id: t.id } })
  }

  async comment(issueId: string, body: string): Promise<void> {
    await this.req(`/rest/api/3/issue/${issueId}/comment`, 'POST', { body: toAdf(body) })
  }

  async logWork(issueId: string, minutes: number, note: string): Promise<void> {
    // Jira wants +0000 rather than Z, and the work ended now, so it started `minutes` ago.
    const started = new Date(Date.now() - minutes * 60_000).toISOString().replace('Z', '+0000')
    await this.req(`/rest/api/3/issue/${issueId}/worklog`, 'POST', { timeSpentSeconds: Math.max(60, Math.round(minutes * 60)), started, ...(note ? { comment: toAdf(note) } : {}) })
  }

  async create(boardId: string, draft: IssueDraft): Promise<Issue> {
    const m = await this.boardMeta(boardId)
    if (!m.board.projectKey) throw new TrackerError(`${m.board.name} isn't tied to a single project, so there's nowhere to create the issue.`)
    const type = m.issueTypes.find((t) => t.toLowerCase() === (draft.type ?? '').toLowerCase()) ?? m.issueTypes.find((t) => t === 'Task') ?? m.issueTypes[0] ?? 'Task'
    const fields: Record<string, unknown> = { project: { key: m.board.projectKey }, issuetype: { name: type }, summary: draft.title }
    if (draft.description) fields.description = toAdf(draft.description)
    if (draft.labels?.length) fields.labels = draft.labels.map((l) => l.replace(/\s+/g, '-'))
    if (draft.assignToMe) fields.assignee = { accountId: (await this.me()).id }
    if (draft.points != null && m.pointsField) fields[m.pointsField] = draft.points
    let created: any
    try {
      created = await this.req<any>('/rest/api/3/issue', 'POST', { fields })
    } catch (e) {
      // Story points are often missing from a type's create screen; the issue matters more than the estimate.
      if (m.pointsField && m.pointsField in fields) {
        delete fields[m.pointsField]
        created = await this.req<any>('/rest/api/3/issue', 'POST', { fields })
      } else throw e
    }
    const key: string = created.key
    const after: string[] = []
    if (draft.addToSprint && m.sprint) {
      await this.req(`/rest/agile/1.0/sprint/${m.sprint.id}/issue`, 'POST', { issues: [key] }).catch((e) => after.push(`add to ${m.sprint!.name} (${e.message})`))
    }
    if (draft.startIn && draft.startIn !== 'todo') {
      const cols = m.columns.filter((c) => c.category === draft.startIn)
      const target = draft.startIn === 'done' ? cols[cols.length - 1] : cols[0]
      if (target) await this.move(key, boardId, target.id).catch((e) => after.push(`move to ${target.name} (${e.message})`))
    }
    if (draft.logMinutes) await this.logWork(key, draft.logMinutes, '').catch((e) => after.push(`log time (${e.message})`))
    if (after.length) throw new TrackerError(`Created ${key}, but couldn't ${after.join('; ')}`)
    return this.toIssue(await this.req<any>(`/rest/api/3/issue/${key}?fields=${this.fields(m)}`), m)
  }

  async update(issueId: string, patch: { title?: string; points?: number; assignToMe?: boolean }, boardId?: string): Promise<void> {
    const fields: Record<string, unknown> = {}
    if (patch.title != null) fields.summary = patch.title
    if (patch.points != null) {
      const m = boardId ? await this.boardMeta(boardId) : undefined
      if (!m?.pointsField) throw new TrackerError("This board doesn't use an estimate field, so points can't be set here.")
      fields[m.pointsField] = patch.points
    }
    if (Object.keys(fields).length) await this.req(`/rest/api/3/issue/${issueId}`, 'PUT', { fields })
    if (patch.assignToMe) await this.req(`/rest/api/3/issue/${issueId}/assignee`, 'PUT', { accountId: (await this.me()).id })
  }
}
