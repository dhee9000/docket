import { useEffect, useState } from 'react'
import type { AiProvider, Board, BoardList, Connection, ProviderKind } from '@shared/types'
import { useStore } from '../store'
import { api } from '../util'

function AddConnection({ onAdded }: { onAdded(c: Connection): void }) {
  const { settings, setSettings, toast } = useStore()
  const [kind, setKind] = useState<ProviderKind>('jira')
  const [f, setF] = useState({ site: '', email: '', token: '', key: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasDemo = settings?.connections.some((c) => c.provider === 'demo')
  const field = (name: keyof typeof f, label: string, placeholder: string, secret = false) => (
    <label>{label}<input type={secret ? 'password' : 'text'} value={f[name]} placeholder={placeholder} spellCheck={false} autoComplete="off" onChange={(e) => setF({ ...f, [name]: e.target.value })} /></label>
  )
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const conn = await api.call('addConnection', { provider: kind, ...f })
      setSettings(await api.call('getSettings'))
      setF({ site: '', email: '', token: '', key: '' })
      toast(`Connected as ${conn.user?.name ?? 'you'}`)
      onAdded(conn)
    } catch (err: any) { setError(err.message) }
    setBusy(false)
  }
  const link = (label: string, url: string) => <a href={url} onClick={(e) => { e.preventDefault(); api.call('openExternal', url) }}>{label}</a>

  return (
    <form className="connect" onSubmit={submit}>
      <div className="tabs dark" role="tablist">
        <button type="button" role="tab" aria-selected={kind === 'jira'} onClick={() => setKind('jira')}>Jira Cloud</button>
        <button type="button" role="tab" aria-selected={kind === 'trello'} onClick={() => setKind('trello')}>Trello</button>
        {!hasDemo && <button type="button" role="tab" aria-selected={kind === 'demo'} onClick={() => setKind('demo')}>Demo workspace</button>}
      </div>
      {kind === 'jira' && (
        <div className="form-grid">
          {field('site', 'Site', 'yourteam.atlassian.net')}
          {field('email', 'Email', 'you@company.com')}
          {field('token', 'API token', 'Paste the token', true)}
          <p className="hint span">Create a token at {link('id.atlassian.com', 'https://id.atlassian.com/manage-profile/security/api-tokens')}. It's stored encrypted with your Mac's keychain and only used to talk to your site.</p>
        </div>
      )}
      {kind === 'trello' && (
        <div className="form-grid">
          {field('key', 'API key', 'Paste the key', true)}
          {field('token', 'Token', 'Paste the token', true)}
          <p className="hint span">Create a Power-Up at {link('trello.com/power-ups/admin', 'https://trello.com/power-ups/admin')} to get an API key, then use its "Token" link to generate a token for your account.</p>
        </div>
      )}
      {kind === 'demo' && <p className="hint">A made-up sprint board that lives only in this app. Nothing is sent anywhere, and it resets when Docket restarts. Good for trying the keys.</p>}
      {error && <p className="form-error">{error}</p>}
      <div className="row"><span className="grow" /><button className="primary" disabled={busy}>{busy ? 'Checking…' : kind === 'demo' ? 'Open the demo' : 'Connect'}</button></div>
    </form>
  )
}

function BoardPicker({ conn }: { conn: Connection }) {
  const { settings, setSettings } = useStore()
  const [list, setList] = useState<BoardList | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  // The tracker does the searching, so boards beyond the first page are still reachable.
  useEffect(() => {
    let stale = false
    const timer = setTimeout(() => {
      api.call('listBoards', conn.id, q.trim() || undefined)
        .then((l) => { if (!stale) { setList(l); setError('') } })
        .catch((e) => { if (!stale) { setList({ boards: [], more: false }); setError(e.message) } })
    }, q ? 250 : 0)
    return () => { stale = true; clearTimeout(timer) }
  }, [conn.id, q])
  const pinned = settings?.boards ?? []
  const isPinned = (b: Board) => pinned.some((p) => p.id === b.id && p.connectionId === b.connectionId)
  const toggle = async (b: Board) => setSettings(await api.call('setPinnedBoards', isPinned(b) ? pinned.filter((p) => !(p.id === b.id && p.connectionId === b.connectionId)) : [...pinned, b]))
  const boards = list?.boards ?? []
  return (
    <div className="picker">
      <input placeholder="Find a board by name, or paste its link" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
      {error && <p className="form-error">{error}</p>}
      {!list && !error && <p className="muted">Loading boards…</p>}
      <ul>
        {boards.map((b) => (
          <li key={b.id}>
            <label className="check"><input type="checkbox" checked={isPinned(b)} onChange={() => toggle(b)} />{b.name}</label>
            <span className="hint">{b.kind === 'trello' ? 'Trello board' : `${b.kind}${b.projectKey ? `, ${b.projectKey}` : ''}`}</span>
          </li>
        ))}
      </ul>
      {list?.more && <p className="muted">Showing the first {boards.length}. Type a name or paste a board link to reach the rest.</p>}
      {list && !boards.length && !error && <p className="muted">{q.trim() ? 'No board matches that. Try pasting its link from the browser.' : "This account can't see any boards."}</p>}
    </div>
  )
}

const providers: [AiProvider, string, string][] = [
  ['claude-code', 'Claude Code', 'Uses the Claude Code session you\'re signed into on this Mac. No key needed.'],
  ['codex', 'Codex', 'Uses the Codex CLI session you\'re signed into on this Mac. No key needed.'],
  ['anthropic', 'Claude API', 'Your own Anthropic API key.'],
  ['openai', 'ChatGPT API', 'Your own OpenAI API key.'],
  ['gemini', 'Gemini API', 'Your own Google AI API key.'],
  ['none', 'No agent', 'Rules still work. Nothing is drafted for you.']
]

function Agent() {
  const { settings, setSettings, toast } = useStore()
  const [key, setKey] = useState('')
  const [testing, setTesting] = useState(false)
  if (!settings) return null
  const ai = settings.ai
  const keyed = ai.provider === 'anthropic' || ai.provider === 'openai' || ai.provider === 'gemini' ? ai.provider : null
  const test = async () => {
    setTesting(true)
    try { toast(await api.call('testAi')) } catch (e: any) { toast(e.message, 'warn') }
    setTesting(false)
  }
  return (
    <>
      <ul className="options" role="radiogroup" aria-label="AI provider">
        {providers.map(([id, name, what]) => (
          <li key={id}>
            <button role="radio" aria-checked={ai.provider === id} onClick={async () => { setKey(''); setSettings(await api.call('saveAi', { provider: id })) }}>
              <span className="radio" aria-hidden /><span><strong>{name}</strong><span className="hint">{what}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {keyed && (
        <div className="form-grid">
          <label>API key
            <input type="password" value={key} autoComplete="off" placeholder={ai.hasKey[keyed] ? 'Saved. Paste a new one to replace it.' : 'Paste the key'} onChange={(e) => setKey(e.target.value)}
              onBlur={async () => { if (key.trim()) { setSettings(await api.call('saveAi', { keys: { [keyed]: key.trim() } })); setKey(''); toast('Key saved') } }} />
          </label>
          <label>Model<input value={ai.models[keyed]} spellCheck={false} onChange={async (e) => setSettings(await api.call('saveAi', { models: { [keyed]: e.target.value } }))} /></label>
        </div>
      )}
      {ai.provider !== 'none' && <div className="row"><span className="hint">Drafting sends today's notes, commit messages and issue titles to this provider.</span><span className="grow" /><button onClick={test} disabled={testing}>{testing ? 'Checking…' : 'Check the connection'}</button></div>}
    </>
  )
}

export function SettingsView() {
  const { settings, setSettings, toast, selectBoard } = useStore()
  const [openConn, setOpenConn] = useState<string | null>(null)
  const [hotkey, setHotkey] = useState(settings?.captureHotkey ?? '')
  if (!settings) return null
  const first = !settings.connections.length
  const src = async (patch: Parameters<typeof api.call<'saveSources'>>[1]) => {
    try { setSettings(await api.call('saveSources', patch)); return true } catch (e: any) { toast(e.message, 'warn'); return false }
  }
  const addFolder = async (kind: 'notes' | 'repo') => {
    const dir = await api.call('pickFolder')
    if (!dir) return
    if (kind === 'notes') src({ notesDir: dir })
    else if (!settings.repos.includes(dir)) src({ repos: [...settings.repos, dir] })
  }

  return (
    <section className="page">
      <header className="stage-head">
        <div>
          <h1>{first ? 'Connect your tracker' : 'Settings'}</h1>
          <p className="sub">{first ? 'Docket keeps your board in step with the work you actually did. Start by connecting Jira or Trello, or open the demo to look around.' : 'Connections, the agent, and where Docket looks for evidence of your day.'}</p>
        </div>
        <span className="grow" />
        {!first && settings.boards.length > 0 && <button className="primary" onClick={() => selectBoard(0)}>Go to {settings.boards[0].name}</button>}
      </header>
      <div className="page-body narrow">
        <h2 className="group-head">Connections</h2>
        <ul className="conns">
          {settings.connections.map((c) => (
            <li key={c.id}>
              <div className="row">
                <span className={`dot ${c.provider}`} aria-hidden />
                <div><strong>{c.name}</strong><p className="muted">{c.provider === 'demo' ? 'Lives only in this app' : `${c.user?.name ?? ''}${c.email ? `, ${c.email}` : ''}`}</p></div>
                <span className="grow" />
                <button onClick={() => setOpenConn(openConn === c.id ? null : c.id)}>{openConn === c.id ? 'Done' : 'Choose boards'}</button>
                <button className="danger" onClick={async () => { setSettings(await api.call('removeConnection', c.id)); toast(`Removed ${c.name}`) }}>Remove</button>
              </div>
              {openConn === c.id && <BoardPicker conn={c} />}
            </li>
          ))}
        </ul>
        <AddConnection onAdded={(c) => setOpenConn(c.id)} />

        <h2 className="group-head">Agent</h2>
        <Agent />

        <h2 className="group-head">Evidence</h2>
        <div className="source">
          <div><strong>Notes folder</strong><p className="muted">{settings.notesDir || 'Not set. Point this at an Obsidian vault or any folder of markdown files. Notes changed today are read during catch-up, and the notepad saves into a Docket folder inside it.'}</p></div>
          <span className="grow" />
          {settings.notesDir && <button onClick={() => src({ notesDir: '' })}>Clear</button>}
          <button onClick={() => addFolder('notes')}>Choose a folder</button>
        </div>
        <div className="source">
          <div><strong>Repositories</strong><p className="muted">{settings.repos.length ? 'Your commits and branch names from today are read during catch-up.' : 'None yet. Add the repositories you work in, and commits that mention an issue become evidence.'}</p></div>
          <span className="grow" />
          <button onClick={() => addFolder('repo')}>Add a repository</button>
        </div>
        <ul className="repos">
          {settings.repos.map((r) => <li key={r}><span className="key">{r}</span><span className="grow" /><button onClick={() => src({ repos: settings.repos.filter((x) => x !== r) })}>Remove</button></li>)}
        </ul>

        <h2 className="group-head">Capture shortcut</h2>
        <div className="source">
          <div><strong>Open the capture slip from any app</strong><p className="muted">Write the keys with plus signs, like Alt+Shift+J or Control+Option+Space.</p></div>
          <span className="grow" />
          <input className="hotkey" value={hotkey} spellCheck={false} onChange={(e) => setHotkey(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }}
            onBlur={async () => { if (hotkey.trim() !== settings.captureHotkey) { if (await src({ captureHotkey: hotkey })) toast('Shortcut saved'); else setHotkey(settings.captureHotkey) } }} />
        </div>
      </div>
    </section>
  )
}
