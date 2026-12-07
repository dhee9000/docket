import { useState } from 'react'
import type { Automations, Category, Template } from '@shared/types'
import { useStore } from '../store'
import { api } from '../util'

export function Toggle({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}><span /></button>
}

export function Rules() {
  const { settings, setSettings, toast } = useStore()
  const [editing, setEditing] = useState<string | null>(null)
  if (!settings) return null
  const a = settings.automations
  const saveA = async (patch: Partial<Automations>) => setSettings(await api.call('saveAutomations', { ...a, ...patch }))
  const saveT = async (list: Template[]) => setSettings(await api.call('saveTemplates', list))
  const patchT = (id: string, patch: Partial<Template>) => saveT(settings.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  const add = async () => {
    const t: Template = { id: `t${Date.now().toString(36)}`, name: 'New template', type: 'Task', titlePrefix: '', body: '', labels: [], assignToMe: true, addToSprint: true, startIn: 'todo' }
    await saveT([...settings.templates, t]); setEditing(t.id)
  }
  const rule = (on: boolean, set: (v: boolean) => void, when: string, then: React.ReactNode) => (
    <li className="rule">
      <Toggle on={on} onChange={set} label={when} />
      <div><p className="rule-when">{when}</p><p className="rule-then">{then}</p></div>
    </li>
  )

  return (
    <section className="page">
      <header className="stage-head"><div><h1>Templates and rules</h1><p className="sub">Defaults that fill in the form, and rules that update the board for you.</p></div></header>
      <div className="page-body narrow">
        <h2 className="group-head">Rules</h2>
        <ul className="rules">
          {rule(a.focusMoves, (v) => saveA({ focusMoves: v }), 'When I start focus on an issue that hasn\'t been started', 'move it to the first in-progress column')}
          {rule(a.focusAssigns, (v) => saveA({ focusAssigns: v }), 'When I start focus on an issue that isn\'t mine', 'assign it to me')}
          {rule(a.stopLogs, (v) => saveA({ stopLogs: v }), 'When I stop focus', <>log the time, if it ran at least <input className="mini" value={a.minLogMinutes} onChange={(e) => saveA({ minLogMinutes: Number(e.target.value.replace(/\D/g, '')) || 0 })} aria-label="Minimum minutes" /> minutes</>)}
          {rule(a.gitFocus, (v) => saveA({ gitFocus: v }), 'When I check out a branch named after an issue', settings.repos.length ? 'start focus on that issue' : 'start focus on that issue (add repositories in Settings first)')}
          {rule(a.nudge, (v) => saveA({ nudge: v }), 'On weekdays', <>remind me to catch up at <input className="mini wide" type="time" value={a.nudgeTime} onChange={(e) => saveA({ nudgeTime: e.target.value })} aria-label="Reminder time" /></>)}
        </ul>

        <div className="row head-row"><h2 className="group-head">Templates</h2><span className="grow" /><button onClick={add}>Add a template</button></div>
        <ul className="templates">
          {settings.templates.map((t) => editing === t.id ? (
            <li key={t.id} className="template editing">
              <div className="form-grid">
                <label>Name<input value={t.name} onChange={(e) => patchT(t.id, { name: e.target.value })} /></label>
                <label>Issue type<input value={t.type} onChange={(e) => patchT(t.id, { type: e.target.value })} /></label>
                <label>Title starts with<input value={t.titlePrefix} onChange={(e) => patchT(t.id, { titlePrefix: e.target.value })} placeholder="nothing" /></label>
                <label>Labels<input value={t.labels.join(', ')} onChange={(e) => patchT(t.id, { labels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="comma separated" /></label>
                <label>Points<input value={t.points ?? ''} onChange={(e) => patchT(t.id, { points: e.target.value.trim() ? Number(e.target.value) || 0 : undefined })} placeholder="none" /></label>
                <label>Starts in<select value={t.startIn} onChange={(e) => patchT(t.id, { startIn: e.target.value as Category })}><option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option></select></label>
              </div>
              <label className="block">Description<textarea rows={5} value={t.body} onChange={(e) => patchT(t.id, { body: e.target.value })} /></label>
              <div className="row">
                <label className="check"><input type="checkbox" checked={t.assignToMe} onChange={(e) => patchT(t.id, { assignToMe: e.target.checked })} />Assign to me</label>
                <label className="check"><input type="checkbox" checked={t.addToSprint} onChange={(e) => patchT(t.id, { addToSprint: e.target.checked })} />Add to the active sprint</label>
                <span className="grow" />
                <button className="danger" onClick={async () => { await saveT(settings.templates.filter((x) => x.id !== t.id)); toast(`Deleted ${t.name}`) }}>Delete template</button>
                <button className="primary" onClick={() => setEditing(null)}>Done</button>
              </div>
            </li>
          ) : (
            <li key={t.id} className="template">
              <div><strong>{t.name}</strong><p className="muted">{t.type}, starts in {t.startIn === 'todo' ? 'to do' : t.startIn === 'doing' ? 'progress' : 'done'}{t.labels.length ? `, labelled ${t.labels.join(', ')}` : ''}{t.points != null ? `, ${t.points} point${t.points === 1 ? '' : 's'}` : ''}</p></div>
              <button onClick={() => setEditing(t.id)}>Edit</button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
