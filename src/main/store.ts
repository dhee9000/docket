import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Settings, Template } from '@shared/types'

const dir = () => {
  const d = process.env.DOCKET_USERDATA || app.getPath('userData')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

export const dataDir = dir

const defaultTemplates: Template[] = [
  { id: 'story', name: 'Story', type: 'Story', titlePrefix: '', body: '## Why\n\n## Done when\n- ', labels: [], assignToMe: true, addToSprint: true, startIn: 'todo' },
  { id: 'bug', name: 'Bug', type: 'Bug', titlePrefix: '', body: '## What happens\n\n## What should happen\n\n## Steps\n1. ', labels: [], assignToMe: true, addToSprint: true, startIn: 'todo' },
  { id: 'interrupt', name: 'Interrupt', type: 'Task', titlePrefix: '', body: 'Unplanned work picked up mid-sprint.', labels: ['unplanned'], assignToMe: true, addToSprint: true, startIn: 'doing' },
  { id: 'did', name: 'Already did it', type: 'Task', titlePrefix: '', body: 'Filed after the fact.', labels: ['unplanned'], points: 1, assignToMe: true, addToSprint: true, startIn: 'done' },
  { id: 'spike', name: 'Spike', type: 'Task', titlePrefix: 'Spike: ', body: '## Question\n\n## Timebox\n', labels: ['spike'], assignToMe: true, addToSprint: true, startIn: 'todo' }
]

const defaults = (): Settings => ({
  connections: [],
  boards: [],
  templates: defaultTemplates,
  automations: { focusMoves: true, focusAssigns: true, stopLogs: true, minLogMinutes: 10, nudge: true, nudgeTime: '16:30', gitFocus: false },
  ai: { provider: 'none', models: { anthropic: 'claude-opus-5-5', openai: 'gpt-5', gemini: 'gemini-2.5-pro' }, hasKey: { anthropic: false, openai: false, gemini: false } },
  notesDir: '',
  repos: [],
  captureHotkey: 'Alt+Shift+J',
  focus: null,
  sessions: [],
  activity: []
})

let settings: Settings | null = null
let secrets: Record<string, string> | null = null

export function getSettings(): Settings {
  if (settings) return settings
  const file = join(dir(), 'settings.json')
  const base = defaults()
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      settings = { ...base, ...saved, automations: { ...base.automations, ...saved.automations }, ai: { ...base.ai, ...saved.ai, models: { ...base.ai.models, ...saved.ai?.models } } }
    } catch {
      settings = base
    }
  } else settings = base
  const s = settings!
  s.ai.hasKey = { anthropic: !!getSecret('ai:anthropic'), openai: !!getSecret('ai:openai'), gemini: !!getSecret('ai:gemini') }
  return s
}

export function save(): Settings {
  const s = getSettings()
  // Keep the log files from growing without bound: two weeks is plenty for catch-up.
  const cutoff = Date.now() - 14 * 864e5
  s.sessions = s.sessions.filter((x) => x.end > cutoff)
  s.activity = s.activity.filter((x) => x.at > cutoff)
  writeFileSync(join(dir(), 'settings.json'), JSON.stringify(s, null, 2))
  return s
}

function loadSecrets(): Record<string, string> {
  if (secrets) return secrets
  const file = join(dir(), 'secrets.bin')
  secrets = {}
  if (existsSync(file)) {
    try {
      const raw = readFileSync(file)
      const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')
      secrets = JSON.parse(text)
    } catch {
      secrets = {}
    }
  }
  return secrets!
}

export function getSecret(name: string): string | undefined {
  return loadSecrets()[name]
}

export function setSecret(name: string, value: string | undefined): void {
  const all = loadSecrets()
  if (value) all[name] = value
  else delete all[name]
  const text = JSON.stringify(all)
  const out = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(text, 'utf8')
  writeFileSync(join(dir(), 'secrets.bin'), out, { mode: 0o600 })
}
