import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { clock, fmtMinutes } from '../util'

// The day as a strip of tape. Solid blocks are time that's on the record,
// outlined blocks are focus time nobody logged, ticks are things filed.
// The empty stretches are the point: that's where the record has nothing.

export function Tape() {
  const { settings, stopFocus, runCatchup, setOverlay } = useStore()
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  if (!settings) return null

  const day = new Date(now); day.setHours(0, 0, 0, 0)
  const sessions = settings.sessions.filter((x) => x.end >= day.getTime())
  const acts = settings.activity.filter((a) => a.at >= day.getTime() && a.kind !== 'focus')
  const f = settings.focus
  const firstMark = Math.min(now, ...sessions.map((x) => x.start), ...acts.map((a) => a.at), f?.startedAt ?? now)
  const startH = Math.min(9, new Date(firstMark).getHours())
  const endH = Math.max(18, new Date(now).getHours() + 1)
  const t0 = day.getTime() + startH * 36e5
  const span = (endH - startH) * 36e5
  const pct = (t: number) => `${Math.max(0, Math.min(100, ((t - t0) / span) * 100))}%`
  const width = (a: number, b: number) => `${Math.max(0.4, ((b - a) / span) * 100)}%`
  const recorded = sessions.filter((x) => x.logged).reduce((n, x) => n + (x.end - x.start) / 6e4, 0)
  const loose = sessions.filter((x) => !x.logged).reduce((n, x) => n + (x.end - x.start) / 6e4, 0)

  return (
    <footer className="tape">
      <button className="tape-track" onClick={() => runCatchup()} title={`Today: ${acts.length} filed, ${fmtMinutes(recorded)} logged${loose >= 1 ? `, ${fmtMinutes(loose)} of focus time not logged` : ''}. Click to catch up.`}>
        {Array.from({ length: endH - startH + 1 }, (_, i) => (
          <span key={i} className="tape-hour" style={{ left: `${(i / (endH - startH)) * 100}%` }}>{((startH + i + 11) % 12) + 1}</span>
        ))}
        {sessions.map((x, i) => <span key={i} className={`tape-block ${x.logged ? 'logged' : 'loose'}`} style={{ left: pct(x.start), width: width(x.start, x.end) }} />)}
        {f && <span className="tape-block live" style={{ left: pct(f.startedAt), width: width(f.startedAt, now) }} />}
        {acts.map((a, i) => <span key={i} className="tape-tick" style={{ left: pct(a.at) }} />)}
        <span className="tape-now" style={{ left: pct(now) }} />
      </button>
      {f ? (
        <div className="tape-focus">
          <span className="live-dot" aria-hidden />
          <span className="key">{f.issueKey}</span>
          <span className="tape-title">{f.title}</span>
          <span className="key">{clock(now - f.startedAt)}</span>
          <button className="ghost small" onClick={() => stopFocus(true)}>Stop</button>
        </div>
      ) : (
        <div className="tape-focus muted">No focus. Press <kbd>f</kbd> on an issue.</div>
      )}
      <button className="ghost small" onClick={() => setOverlay({ kind: 'palette' })}>Commands <kbd>⌘K</kbd></button>
    </footer>
  )
}
