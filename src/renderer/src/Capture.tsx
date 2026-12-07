import { useEffect, useRef, useState } from 'react'
import type { Issue, Settings } from '@shared/types'
import { api, fmtMinutes, parseDuration } from './util'

type Mode = 'new' | 'note' | 'time'

// The slip that opens over whatever app is in front. One line, Enter, gone.

export function Capture() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [mode, setMode] = useState<Mode>('new')
  const [text, setText] = useState('')
  const [tplIdx, setTplIdx] = useState(0)
  const [boardIdx, setBoardIdx] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stamp, setStamp] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const load = () => api.call('getSettings').then((s) => { setSettings(s); setMode(s.focus ? 'note' : 'new') })
    load()
    const offs = [api.on('capture-shown', () => { load(); setText(''); setError(''); setStamp(''); input.current?.focus() }), api.on('settings', setSettings)]
    return () => offs.forEach((off) => off())
  }, [])

  if (!settings) return null
  const f = settings.focus
  const modes: Mode[] = f ? ['note', 'time', 'new'] : ['new']
  const tpl = settings.templates[tplIdx]
  const board = settings.boards[boardIdx]
  const focusIssue = f && ({ id: f.issueId, key: f.issueKey, connectionId: f.connectionId, boardId: f.boardId, title: f.title } as Issue)
  const minutes = mode === 'time' ? parseDuration(text.split(/\s+/)[0] ?? '') : null

  const submit = async () => {
    if (!text.trim() || busy) return
    setBusy(true); setError('')
    try {
      if (mode === 'new') {
        if (!board) throw new Error('Pin a board in Docket first, so the issue has somewhere to go.')
        const issue = await api.call('createIssue', board.connectionId, board.id, {
          title: `${tpl?.titlePrefix ?? ''}${text.trim()}`, description: tpl?.body, type: tpl?.type, labels: tpl?.labels, points: tpl?.points,
          assignToMe: tpl?.assignToMe ?? true, addToSprint: tpl?.addToSprint ?? true, startIn: tpl?.startIn
        })
        setStamp(`Filed ${issue.key}`)
      } else if (mode === 'note' && focusIssue) {
        await api.call('addComment', focusIssue, text.trim())
        setStamp(`Noted on ${focusIssue.key}`)
      } else if (mode === 'time' && focusIssue) {
        if (!minutes) throw new Error('Start with the time, like 45m or 1h 30m, then an optional note.')
        await api.call('logWork', focusIssue, minutes, text.trim().split(/\s+/).slice(1).join(' '))
        setStamp(`Logged ${fmtMinutes(minutes)}`)
      }
      setText('')
      setTimeout(() => api.call('hideCapture'), 900)
    } catch (e: any) { setError(e.message) }
    setBusy(false)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return void api.call('hideCapture')
    if (e.key === 'Enter') { e.preventDefault(); return void submit() }
    if (e.key === 'Tab') {
      e.preventDefault()
      if (mode === 'new' && settings.templates.length > 1 && !e.shiftKey) {
        // Tab walks the templates first, then moves on to the next mode.
        if (tplIdx < settings.templates.length - 1) return setTplIdx(tplIdx + 1)
        setTplIdx(0)
      }
      setMode(modes[(modes.indexOf(mode) + 1) % modes.length])
    }
    if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key) && settings.boards[Number(e.key) - 1]) { e.preventDefault(); setBoardIdx(Number(e.key) - 1) }
  }

  const heading = mode === 'new' ? `New ${tpl?.name.toLowerCase() ?? 'issue'}${board ? ` on ${board.name}` : ''}` : mode === 'note' ? `Note on ${f?.issueKey}` : `Log time on ${f?.issueKey}`
  const placeholder = mode === 'new' ? (tpl?.startIn === 'done' ? 'What did you just do?' : 'What needs doing?') : mode === 'note' ? 'Where are you at with it?' : '45m reviewing the retry logic'

  return (
    <div className="capture-wrap">
      <div className={`slip capture paper-${mode === 'new' ? (tpl?.startIn === 'done' ? 'mint' : 'canary') : mode === 'note' ? 'canary' : 'mint'}`}>
        <div className="perf" aria-hidden />
        <div className="slip-head">
          <span className="slip-kind">{heading}</span>
          {mode !== 'new' && f && <span className="hint clip">{f.title}</span>}
        </div>
        <input ref={input} autoFocus className="slip-title" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} spellCheck={false} disabled={!!stamp} />
        {mode === 'new' && (
          <div className="tabs" role="tablist">
            {settings.templates.map((t, i) => <button key={t.id} role="tab" tabIndex={-1} aria-selected={i === tplIdx} onClick={() => { setTplIdx(i); input.current?.focus() }}>{t.name}</button>)}
          </div>
        )}
        {error && <p className="docket-error">{error}</p>}
        <div className="slip-foot">
          <span className="hint"><kbd>tab</kbd> {mode === 'new' ? 'next template' : 'switch'}{settings.boards.length > 1 && mode === 'new' ? <> <kbd>⌘1</kbd> board</> : null} <kbd>esc</kbd> close</span>
          <span className="grow" />
          <button className="ink" tabIndex={-1} disabled={!text.trim() || busy} onClick={submit}>{busy ? 'Filing…' : mode === 'new' ? 'Create' : mode === 'note' ? 'Comment' : 'Log'} <kbd>↵</kbd></button>
        </div>
        {stamp && <span className="stamp filed">{stamp}</span>}
      </div>
    </div>
  )
}
