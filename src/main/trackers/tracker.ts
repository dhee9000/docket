import type { Board, BoardData, BoardList, Issue, IssueDetail, IssueDraft, User } from '@shared/types'

/** One adapter per work tracker. Everything above this line is tracker-agnostic. */
export interface Tracker {
  me(): Promise<User>
  listBoards(query?: string): Promise<BoardList>
  getBoard(boardId: string): Promise<Board>
  loadBoard(boardId: string): Promise<BoardData>
  myIssues(): Promise<Issue[]>
  getIssue(issueId: string, boardId?: string): Promise<IssueDetail>
  move(issueId: string, boardId: string, columnId: string): Promise<void>
  comment(issueId: string, body: string): Promise<void>
  logWork(issueId: string, minutes: number, note: string): Promise<void>
  create(boardId: string, draft: IssueDraft): Promise<Issue>
  update(issueId: string, patch: { title?: string; points?: number; assignToMe?: boolean }, boardId?: string): Promise<void>
}

export class TrackerError extends Error {}

export async function http<T>(url: string, init: RequestInit & { label: string }): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw new TrackerError(`Could not reach ${init.label}. Check your network connection.`)
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = text.slice(0, 300)
    try {
      const j = JSON.parse(text)
      detail = [...(j.errorMessages ?? []), ...Object.values(j.errors ?? {}), j.message].filter(Boolean).join(' ') || detail
    } catch {}
    if (res.status === 401) throw new TrackerError(`${init.label} rejected the credentials. Check the email and token.`)
    if (res.status === 403) throw new TrackerError(`${init.label} says you don't have permission for that. ${detail}`)
    throw new TrackerError(`${init.label} returned ${res.status}. ${detail}`)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const formatMinutes = (m: number): string => {
  const h = Math.floor(m / 60)
  const r = m % 60
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`
}
