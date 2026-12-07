export const fmtMinutes = (m: number): string => {
  const h = Math.floor(m / 60)
  const r = Math.round(m % 60)
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`
}

/** "90", "90m", "1h", "1.5h", "1h 30m" → minutes. Null when it isn't a duration. */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s))
  const m = /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m?)?$/.exec(s)
  if (!m || (!m[1] && !m[2])) return null
  return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0))
}
