// Types shared by the main process, preload bridge and renderer.

export type ProviderKind = 'jira' | 'trello' | 'demo'
export type Category = 'todo' | 'doing' | 'done'

export interface Connection {
  id: string
  provider: ProviderKind
  name: string
  site?: string // Jira: https://acme.atlassian.net
  email?: string // Jira account email
  user?: User
}

export interface User {
  id: string
  name: string
  avatar?: string
}

export interface Board {
  id: string
  connectionId: string
  provider: ProviderKind
  name: string
  kind: 'scrum' | 'kanban' | 'trello'
  projectKey?: string
}

/** One page of a board list. `more` means the tracker has boards beyond these; search by name to reach them. */
export interface BoardList {
  boards: Board[]
  more: boolean
}

export interface Column {
  id: string
  name: string
  category: Category
}

export interface Issue {
  id: string // what the provider API needs (Jira key, Trello card id)
  key: string // what people say out loud (ABC-12, #34)
  connectionId: string
  boardId?: string
  title: string
  columnId?: string
  status: string
  category: Category
  type: string
  assignee?: User
  priority?: string
  points?: number
  labels: string[]
  url: string
  updated: string
  parentKey?: string
}

export interface Comment {
  id: string
  author: string
  body: string
  created: string
}

export interface IssueDetail extends Issue {
  description: string
  comments: Comment[]
  loggedSeconds?: number
}

export interface Sprint {
  id: string
  name: string
  endDate?: string
}

export interface BoardData {
  board: Board
  columns: Column[]
  issues: Issue[]
  sprint?: Sprint
  issueTypes: string[]
  me?: User
  canLogWork: boolean
}

export interface IssueDraft {
  title: string
  description?: string
  type?: string
  labels?: string[]
  points?: number
  assignToMe?: boolean
  addToSprint?: boolean
  startIn?: Category
  logMinutes?: number
}

export interface Template {
  id: string
  name: string
  type: string
  titlePrefix: string
  body: string
  labels: string[]
  points?: number
  assignToMe: boolean
  addToSprint: boolean
  startIn: Category
}

export interface Automations {
  focusMoves: boolean // starting focus moves the issue to in-progress
  focusAssigns: boolean // starting focus assigns it to me
  stopLogs: boolean // stopping focus logs the time
  minLogMinutes: number
  nudge: boolean // weekday reminder to run catch-up
  nudgeTime: string // "16:30"
  gitFocus: boolean // checking out a branch named after an issue starts focus
}

export type AiProvider = 'anthropic' | 'openai' | 'gemini' | 'claude-code' | 'codex' | 'none'

export interface AiSettings {
  provider: AiProvider
  models: { anthropic: string; openai: string; gemini: string }
  hasKey: { anthropic: boolean; openai: boolean; gemini: boolean }
}

export interface Focus {
  connectionId: string
  boardId?: string
  issueId: string
  issueKey: string
  title: string
  startedAt: number
}

export interface Session {
  connectionId: string
  boardId?: string
  issueId: string
  issueKey: string
  title: string
  start: number
  end: number
  logged: boolean
}

export interface Activity {
  at: number
  kind: 'comment' | 'move' | 'worklog' | 'create' | 'focus'
  issueKey: string
  text: string
}

export type ProposalKind = 'comment' | 'move' | 'worklog' | 'create'

export interface Proposal {
  id: string
  kind: ProposalKind
  connectionId: string
  boardId?: string
  issueId?: string
  issueKey?: string
  issueTitle?: string
  title?: string // create: summary of the new issue
  body?: string // comment text, worklog note, or new issue description
  toColumn?: string // move: the column to move to
  startIn?: Category // create: where the new issue starts
  minutes?: number
  type?: string
  points?: number
  reason: string // the evidence, shown to the person reviewing
  source: 'agent' | 'rule'
  state: 'pending' | 'filed' | 'void' | 'failed'
  error?: string
}

export interface Signal {
  kind: 'note' | 'commit' | 'branch' | 'session' | 'filed'
  at: number
  text: string
  where: string
  keys: string[]
}

export interface Settings {
  connections: Connection[]
  boards: Board[] // pinned, in ⌘1…9 order
  templates: Template[]
  automations: Automations
  ai: AiSettings
  notesDir: string
  repos: string[]
  captureHotkey: string
  focus: Focus | null
  sessions: Session[]
  activity: Activity[]
}

export interface CatchupResult {
  summary: string
  proposals: Proposal[]
  signals: Signal[]
  usedAgent: boolean
  agentError?: string
}

export interface NewConnection {
  provider: ProviderKind
  site?: string
  email?: string
  token?: string
  key?: string // Trello API key
}

/** Everything the renderer can ask the main process to do. */
export interface Api {
  getSettings(): Settings
  addConnection(c: NewConnection): Connection
  removeConnection(id: string): Settings
  /** `query` is a name to search for, or a pasted link to one board. */
  listBoards(connectionId: string, query?: string): BoardList
  /** Finds the board a pasted link points at, pins it if it isn't already, and says where it sits. */
  openBoardLink(url: string): { settings: Settings; index: number }
  setPinnedBoards(boards: Board[]): Settings
  loadBoard(connectionId: string, boardId: string): BoardData
  myIssues(): Issue[]
  getIssue(connectionId: string, issueId: string, boardId?: string): IssueDetail
  moveIssue(issue: Issue, columnId: string): void
  addComment(issue: Issue, body: string): void
  logWork(issue: Issue, minutes: number, note: string): void
  createIssue(connectionId: string, boardId: string, draft: IssueDraft): Issue
  updateIssue(issue: Issue, patch: { title?: string; points?: number; assignToMe?: boolean }): void
  saveTemplates(t: Template[]): Settings
  saveAutomations(a: Automations): Settings
  saveAi(patch: { provider?: AiProvider; models?: Partial<AiSettings['models']>; keys?: Partial<Record<'anthropic' | 'openai' | 'gemini', string>> }): Settings
  testAi(): string
  saveSources(patch: { notesDir?: string; repos?: string[]; captureHotkey?: string }): Settings
  pickFolder(): string | null
  startFocus(issue: Issue): Settings
  stopFocus(log: boolean): Settings
  readNotepad(): string
  writeNotepad(text: string): void
  runCatchup(instruction?: string): CatchupResult
  applyProposal(p: Proposal): Proposal
  polish(rough: string, template: Template | null): { title: string; description: string }
  openExternal(url: string): void
  hideCapture(): void
  showMain(view?: string): void
}

export type ApiMethod = keyof Api
export type Bridge = {
  call<M extends ApiMethod>(method: M, ...args: Parameters<Api[M]>): Promise<ReturnType<Api[M]>>
  on(event: string, cb: (payload: any) => void): () => void
  window: 'main' | 'capture'
  initialView?: string
}
