import type { Connection } from '@shared/types'
import { getSecret, getSettings } from '../store'
import { DemoTracker } from './demo'
import { JiraTracker } from './jira'
import { TrelloTracker } from './trello'
import { TrackerError, type Tracker } from './tracker'

const cache = new Map<string, Tracker>()

export function build(conn: Connection, secrets: { token?: string; key?: string }): Tracker {
  if (conn.provider === 'demo') return new DemoTracker(conn)
  if (conn.provider === 'trello') return new TrelloTracker(conn, secrets.key ?? '', secrets.token ?? '')
  return new JiraTracker(conn, secrets.token ?? '')
}

export function tracker(connectionId: string): Tracker {
  const hit = cache.get(connectionId)
  if (hit) return hit
  const conn = getSettings().connections.find((c) => c.id === connectionId)
  if (!conn) throw new TrackerError('That connection was removed. Add it again in Settings.')
  const t = build(conn, { token: getSecret(`conn:${conn.id}:token`), key: getSecret(`conn:${conn.id}:key`) })
  cache.set(connectionId, t)
  return t
}

export function forget(connectionId: string): void {
  cache.delete(connectionId)
}

export function remember(connectionId: string, t: Tracker): void {
  cache.set(connectionId, t)
}
