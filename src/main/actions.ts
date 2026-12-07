import type { Activity, BoardData, Issue, IssueDraft, Settings } from '@shared/types'
import { getSettings, save } from './store'
import { tracker } from './trackers'
import { formatMinutes } from './trackers/tracker'

// Every write to a tracker goes through here so it lands in the activity log.
// Catch-up reads that log to avoid proposing something that's already filed.

let emitFn: (event: string, payload?: unknown) => void = () => {}
export const onEmit = (fn: typeof emitFn) => (emitFn = fn)
export const emit = (event: string, payload?: unknown) => emitFn(event, payload)

const boards = new Map<string, BoardData>()
const bk = (c: string, b: string) => `${c}:${b}`

export function record(kind: Activity['kind'], issueKey: string, text: string): void {
  getSettings().activity.push({ at: Date.now(), kind, issueKey, text })
  save()
  emit('settings', getSettings())
}

export async function loadBoard(connectionId: string, boardId: string): Promise<BoardData> {
  const data = await tracker(connectionId).loadBoard(boardId)
  boards.set(bk(connectionId, boardId), data)
  return data
}

export async function boardData(connectionId: string, boardId: string): Promise<BoardData> {
  return boards.get(bk(connectionId, boardId)) ?? loadBoard(connectionId, boardId)
}

export async function moveIssue(issue: Issue, columnId: string): Promise<void> {
  if (!issue.boardId) throw new Error(`Open ${issue.key} from its board to move it.`)
  await tracker(issue.connectionId).move(issue.id, issue.boardId, columnId)
  const col = (await boardData(issue.connectionId, issue.boardId)).columns.find((c) => c.id === columnId)
  record('move', issue.key, `Moved ${issue.key} to ${col?.name ?? 'another column'}`)
}

export async function addComment(issue: Issue, body: string): Promise<void> {
  await tracker(issue.connectionId).comment(issue.id, body)
  record('comment', issue.key, `Commented on ${issue.key}: ${body.slice(0, 140)}`)
}

export async function logWork(issue: Pick<Issue, 'connectionId' | 'id' | 'key'>, minutes: number, note: string): Promise<void> {
  await tracker(issue.connectionId).logWork(issue.id, minutes, note)
  // Time logged by hand covers any focus sessions on the same issue.
  for (const s of getSettings().sessions) if (s.issueId === issue.id && s.connectionId === issue.connectionId) s.logged = true
  record('worklog', issue.key, `Logged ${formatMinutes(minutes)} on ${issue.key}${note ? `: ${note.slice(0, 100)}` : ''}`)
}

export async function createIssue(connectionId: string, boardId: string, draft: IssueDraft): Promise<Issue> {
  const issue = await tracker(connectionId).create(boardId, draft)
  record('create', issue.key, `Created ${issue.key}: ${issue.title}`)
  return issue
}

export async function startFocus(issue: Issue): Promise<Settings> {
  const s = getSettings()
  if (s.focus?.issueId === issue.id && s.focus.connectionId === issue.connectionId) return s
  if (s.focus) await stopFocus(s.automations.stopLogs)
  s.focus = { connectionId: issue.connectionId, boardId: issue.boardId, issueId: issue.id, issueKey: issue.key, title: issue.title, startedAt: Date.now() }
  save()
  // The automations are conveniences. If the workflow refuses one, focus still starts.
  const problems: string[] = []
  if (s.automations.focusMoves && issue.category === 'todo' && issue.boardId) {
    try {
      const data = await boardData(issue.connectionId, issue.boardId)
      const target = data.columns.find((c) => c.category === 'doing')
      if (target) await moveIssue(issue, target.id)
    } catch (e: any) { problems.push(e.message) }
  }
  if (s.automations.focusAssigns) {
    try {
      const me = await tracker(issue.connectionId).me()
      if (issue.assignee?.id !== me.id) await tracker(issue.connectionId).update(issue.id, { assignToMe: true }, issue.boardId)
    } catch (e: any) { problems.push(e.message) }
  }
  if (problems.length) emit('toast', { tone: 'warn', text: `Focus started, but: ${problems.join(' ')}` })
  emit('settings', s)
  emit('changed')
  return s
}

export async function stopFocus(log: boolean): Promise<Settings> {
  const s = getSettings()
  const f = s.focus
  if (!f) return s
  const end = Date.now()
  const minutes = Math.max(1, Math.round((end - f.startedAt) / 60_000))
  const session = { connectionId: f.connectionId, boardId: f.boardId, issueId: f.issueId, issueKey: f.issueKey, title: f.title, start: f.startedAt, end, logged: false }
  s.sessions.push(session)
  s.focus = null
  save()
  if (log && minutes >= s.automations.minLogMinutes) {
    try {
      // Round to five minutes: worklogs read better and nobody audits the seconds.
      const rounded = Math.max(5, Math.round(minutes / 5) * 5)
      await tracker(f.connectionId).logWork(f.issueId, rounded, '')
      session.logged = true
      record('worklog', f.issueKey, `Logged ${formatMinutes(rounded)} on ${f.issueKey}`)
      emit('toast', { tone: 'ok', text: `Logged ${formatMinutes(rounded)} on ${f.issueKey}` })
    } catch (e: any) {
      emit('toast', { tone: 'warn', text: `Couldn't log time on ${f.issueKey}: ${e.message} It'll show up in catch-up.` })
    }
  }
  save()
  emit('settings', s)
  return s
}
