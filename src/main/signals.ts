import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Signal } from '@shared/types'
import { dataDir, getSettings } from './store'

// Signals are the traces a day of work leaves on this machine. Catch-up reads
// them to work out what the tracker is missing.

export const KEY = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g
export const keysIn = (s: string): string[] => [...new Set(s.match(KEY) ?? [])]

/** Before noon "the day" still includes yesterday, since that's when people catch up on it. */
export function windowStart(): number {
  const d = new Date()
  const noon = d.getHours() >= 12
  d.setHours(0, 0, 0, 0)
  return noon ? d.getTime() : d.getTime() - 864e5
}

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function notepadPath(): string {
  const { notesDir } = getSettings()
  const dir = notesDir && existsSync(notesDir) ? join(notesDir, 'Docket') : join(dataDir(), 'notepad')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, `${today()}.md`)
}

export function readNotepad(): string {
  const p = notepadPath()
  return existsSync(p) ? readFileSync(p, 'utf8') : ''
}

export function writeNotepad(text: string): void {
  writeFileSync(notepadPath(), text)
}

function recentNotes(since: number): Signal[] {
  const { notesDir } = getSettings()
  const roots = [join(dataDir(), 'notepad')]
  if (notesDir && existsSync(notesDir)) roots.push(notesDir)
  const files: { path: string; at: number }[] = []
  const walk = (dir: string, depth: number) => {
    if (depth > 5 || files.length > 400) return
    let entries: string[]
    try { entries = readdirSync(dir) } catch { return }
    for (const name of entries) {
      if (name.startsWith('.') || name === 'node_modules') continue
      const path = join(dir, name)
      let st
      try { st = statSync(path) } catch { continue }
      if (st.isDirectory()) walk(path, depth + 1)
      else if (name.endsWith('.md') && st.mtimeMs >= since && st.size < 400_000) files.push({ path, at: st.mtimeMs })
    }
  }
  roots.filter(existsSync).forEach((r) => walk(r, 0))
  return files
    .sort((a, b) => b.at - a.at)
    .slice(0, 12)
    .map((f) => {
      const text = readFileSync(f.path, 'utf8').trim()
      return { kind: 'note' as const, at: f.at, text: text.slice(0, 6000), where: basename(f.path), keys: keysIn(text) }
    })
    .filter((s) => s.text)
}

const git = (repo: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile('git', ['-C', repo, ...args], { timeout: 10_000, maxBuffer: 4e6 }, (err, out) => resolve(err ? '' : out.trim()))
  })

export async function currentBranch(repo: string): Promise<string> {
  return git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])
}

async function repoSignals(repo: string, since: number): Promise<Signal[]> {
  if (!existsSync(join(repo, '.git'))) return []
  const name = basename(repo)
  const out: Signal[] = []
  const email = await git(repo, ['config', 'user.email'])
  const log = await git(repo, ['log', '--all', '--no-merges', `--since=${new Date(since).toISOString()}`, ...(email ? [`--author=${email}`] : []), '--pretty=%at%x1f%s%x1f%D', '-n', '80'])
  for (const line of log.split('\n').filter(Boolean)) {
    const [at, subject, refs] = line.split('\x1f')
    out.push({ kind: 'commit', at: Number(at) * 1000, text: subject, where: name, keys: keysIn(`${subject} ${refs ?? ''}`) })
  }
  const branch = await currentBranch(repo)
  if (branch && branch !== 'HEAD' && keysIn(branch.toUpperCase()).length) {
    out.push({ kind: 'branch', at: Date.now(), text: `On branch ${branch}`, where: name, keys: keysIn(branch.toUpperCase()) })
  }
  return out
}

export async function collectSignals(): Promise<Signal[]> {
  const since = windowStart()
  const s = getSettings()
  const out: Signal[] = [...recentNotes(since)]
  for (const repo of s.repos) out.push(...(await repoSignals(repo, since)))
  for (const x of s.sessions.filter((x) => x.end >= since)) {
    const mins = Math.round((x.end - x.start) / 60_000)
    out.push({ kind: 'session', at: x.end, text: `Focused ${mins}m on ${x.issueKey} ${x.title}${x.logged ? ' (time logged)' : ' (time not logged)'}`, where: 'Focus timer', keys: [x.issueKey] })
  }
  for (const a of s.activity.filter((a) => a.at >= since && a.kind !== 'focus')) {
    out.push({ kind: 'filed', at: a.at, text: a.text, where: 'Already filed', keys: [a.issueKey] })
  }
  return out.sort((a, b) => b.at - a.at)
}
