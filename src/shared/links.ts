export type BoardLink =
  | { provider: 'jira'; host: string; boardId: string }
  | { provider: 'trello'; boardId: string }

/**
 * Reads the board out of a link copied from the browser's address bar.
 * Returns null for anything that isn't a board link, so callers can treat the text as a plain search.
 */
export function parseBoardLink(text: string): BoardLink | null {
  const raw = text.trim()
  if (!raw || /\s/.test(raw)) return null
  let u: URL
  try {
    // People also paste links without the scheme.
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase()
  if (!host.includes('.')) return null
  if (host === 'trello.com' || host.endsWith('.trello.com')) {
    const short = u.pathname.match(/^\/b\/([A-Za-z0-9]+)/)?.[1]
    return short ? { provider: 'trello', boardId: short } : null
  }
  // Jira: …/projects/KEY/boards/123, …/people/…/boards/123, or the older RapidBoard.jspa?rapidView=123.
  const id = u.pathname.match(/\/boards\/(\d+)(?:\/|$)/)?.[1] ?? (/\/RapidBoard\.jspa$/i.test(u.pathname) ? u.searchParams.get('rapidView') : null)
  return id && /^\d+$/.test(id) ? { provider: 'jira', host, boardId: id } : null
}

export const hostOf = (site: string | undefined): string => {
  try {
    return new URL(site ?? '').hostname.toLowerCase()
  } catch {
    return ''
  }
}
