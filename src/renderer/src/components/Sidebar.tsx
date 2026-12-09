import { useStore, type View } from '../store'

const providerName = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', 'claude-code': 'Claude Code', codex: 'Codex', none: 'No agent' }

export function Sidebar() {
  const { settings, view, boardIdx, go, selectBoard, catchup, runCatchup } = useStore()
  if (!settings) return null
  const pending = catchup?.proposals.filter((p) => p.state === 'pending').length ?? 0
  const nav = (v: View, label: string, keys: string, extra?: React.ReactNode) => (
    <button className="nav" aria-current={view === v ? 'page' : undefined} onClick={() => (v === 'catchup' && !catchup ? runCatchup() : go(v))}>
      <span>{label}</span>
      {extra}
      <kbd>{keys}</kbd>
    </button>
  )
  return (
    <aside className="sidebar">
      <div className="brand">
        <svg viewBox="0 0 32 32" aria-hidden>
          <rect x="6" y="3" width="19" height="25" rx="2" fill="#F5D94E" transform="rotate(-7 16 16)" />
          <g transform="rotate(-16 19 20)"><rect x="12.5" y="16" width="14" height="9" rx="2" fill="#F5D94E" stroke="#3A36B8" strokeWidth="2.4" /><path d="M16.6 20.6 l2 2 l4 -4.3" fill="none" stroke="#3A36B8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></g>
        </svg>
        Docket
      </div>
      <nav>
        {nav('mine', 'My work', 'g m')}
        {nav('catchup', 'Catch-up', 'g c', pending > 0 && <span className="count">{pending}</span>)}
      </nav>
      <h2 className="side-head">Boards</h2>
      <nav>
        {settings.boards.map((b, i) => (
          <button key={`${b.connectionId}:${b.id}`} className="nav" aria-current={view === 'board' && boardIdx === i ? 'page' : undefined} onClick={() => selectBoard(i)}>
            <span className={`dot ${b.provider}`} aria-hidden />
            <span className="grow">{b.name}</span>
            {i < 9 && <kbd>⌘{i + 1}</kbd>}
          </button>
        ))}
        {!settings.boards.length && <p className="side-empty">No boards pinned yet. Connect a tracker in Settings to add some.</p>}
      </nav>
      <div className="side-foot">
        <nav>
          {nav('rules', 'Templates and rules', 'g r')}
          {nav('settings', 'Settings', '⌘,')}
        </nav>
        <button className="agent" onClick={() => go('settings')} title="Change the AI provider">
          <span className={`pip ${settings.ai.provider === 'none' ? 'off' : 'on'}`} aria-hidden />
          {providerName[settings.ai.provider]}
        </button>
      </div>
    </aside>
  )
}
