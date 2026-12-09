import { create } from 'zustand'
import type { BoardData, CatchupResult, Issue, IssueDetail, IssueDraft, Proposal, Settings } from '@shared/types'
import { api, fmtMinutes } from './util'

export type View = 'board' | 'mine' | 'catchup' | 'rules' | 'settings'
export type Overlay =
  | null
  | { kind: 'palette' }
  | { kind: 'composer'; templateId?: string }
  | { kind: 'log'; issue: Issue }
  | { kind: 'move'; issue: Issue }
  | { kind: 'shortcuts' }

interface Toast { id: number; text: string; tone: 'ok' | 'warn' }

interface State {
  settings: Settings | null
  view: View
  boardIdx: number
  data: BoardData | null
  loading: boolean
  error: string
  selectedId: string | null
  open: Issue | null
  detail: IssueDetail | null
  filter: string
  mine: Issue[]
  mineLoading: boolean
  overlay: Overlay
  toasts: Toast[]
  catchup: CatchupResult | null
  catchupRunning: boolean
  catchupError: string
  cursor: number // selected proposal in catch-up

  init(): Promise<void>
  setSettings(s: Settings): void
  go(view: View): void
  selectBoard(i: number): Promise<void>
  openBoardLink(url: string): Promise<void>
  refresh(quiet?: boolean): Promise<void>
  loadMine(): Promise<void>
  select(id: string | null): void
  openIssue(issue: Issue | null): Promise<void>
  setFilter(f: string): void
  setOverlay(o: Overlay): void
  toast(text: string, tone?: 'ok' | 'warn'): void
  move(issue: Issue, columnId: string): Promise<void>
  comment(issue: Issue, body: string): Promise<boolean>
  log(issue: Issue, minutes: number, note: string): Promise<boolean>
  assign(issue: Issue): Promise<void>
  toggleFocus(issue: Issue): Promise<void>
  stopFocus(log: boolean): Promise<void>
  createIssue(draft: IssueDraft): Promise<boolean>
  runCatchup(instruction?: string): Promise<void>
  setCursor(i: number): void
  editProposal(id: string, patch: Partial<Proposal>): void
  decide(id: string, verdict: 'file' | 'void'): Promise<void>
  fileAll(): Promise<void>
}

let toastId = 0

export const useStore = create<State>((set, get) => {
  const fail = (e: unknown) => get().toast(e instanceof Error ? e.message : String(e), 'warn')
  const pinned = () => get().settings?.boards[get().boardIdx]

  return {
    settings: null, view: 'board', boardIdx: 0, data: null, loading: false, error: '', selectedId: null, open: null, detail: null,
    filter: '', mine: [], mineLoading: false, overlay: null, toasts: [], catchup: null, catchupRunning: false, catchupError: '', cursor: 0,

    async init() {
      const settings = await api.call('getSettings')
      set({ settings })
      const view = api.initialView as View
      if (!settings.boards.length) return set({ view: 'settings' })
      await get().selectBoard(0)
      if (view && view !== 'board') get().go(view)
    },

    setSettings: (settings) => set({ settings }),

    go(view) {
      set({ view, overlay: null })
      if (view === 'mine') get().loadMine()
      if (view === 'board' && !get().data) get().refresh()
    },

    async selectBoard(i) {
      const s = get().settings
      if (!s?.boards[i]) return
      set({ boardIdx: i, view: 'board', data: null, selectedId: null, open: null, detail: null, filter: '', overlay: null })
      await get().refresh()
    },

    async openBoardLink(url) {
      try {
        const known = get().settings?.boards.length ?? 0
        const { settings, index } = await api.call('openBoardLink', url)
        set({ settings })
        if (settings.boards.length > known) get().toast(`Pinned ${settings.boards[index].name} to the sidebar.`)
        await get().selectBoard(index)
      } catch (e) { fail(e) }
    },

    async refresh(quiet) {
      const b = pinned()
      if (!b) return set({ data: null })
      if (!quiet) set({ loading: true, error: '' })
      try {
        const data = await api.call('loadBoard', b.connectionId, b.id)
        // A slow response for a board the person has already left must not overwrite the new one.
        if (pinned()?.id !== b.id) return
        const sel = get().selectedId
        set({ data, loading: false, error: '', selectedId: sel && data.issues.some((i) => i.id === sel) ? sel : null })
      } catch (e: any) {
        if (pinned()?.id === b.id) set({ loading: false, error: e.message })
      }
    },

    async loadMine() {
      set({ mineLoading: true })
      try { set({ mine: await api.call('myIssues'), mineLoading: false }) }
      catch (e) { set({ mineLoading: false }); fail(e) }
    },

    select: (selectedId) => set({ selectedId }),

    async openIssue(issue) {
      set({ open: issue, detail: null })
      if (!issue) return
      set({ selectedId: issue.id })
      try {
        const detail = await api.call('getIssue', issue.connectionId, issue.id, issue.boardId)
        if (get().open?.id === issue.id) set({ detail })
      } catch (e) { fail(e) }
    },

    setFilter: (filter) => set({ filter }),
    setOverlay: (overlay) => set({ overlay }),

    toast(text, tone = 'ok') {
      const id = ++toastId
      set({ toasts: [...get().toasts, { id, text, tone }] })
      setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), tone === 'warn' ? 7000 : 3200)
    },

    async move(issue, columnId) {
      const data = get().data
      const col = data?.columns.find((c) => c.id === columnId)
      if (!data || !col || issue.columnId === columnId) return
      // Move the card first; put it back if the tracker refuses.
      set({ data: { ...data, issues: data.issues.map((i) => (i.id === issue.id ? { ...i, columnId, status: col.name, category: col.category } : i)) } })
      try {
        await api.call('moveIssue', issue, columnId)
        get().toast(`Moved ${issue.key} to ${col.name}`)
        if (get().open?.id === issue.id) get().openIssue({ ...issue, columnId, status: col.name, category: col.category })
      } catch (e) { fail(e); get().refresh(true) }
    },

    async comment(issue, body) {
      try {
        await api.call('addComment', issue, body)
        get().toast(`Commented on ${issue.key}`)
        if (get().open?.id === issue.id) get().openIssue(issue)
        return true
      } catch (e) { fail(e); return false }
    },

    async log(issue, minutes, note) {
      try {
        await api.call('logWork', issue, minutes, note)
        get().toast(`Logged ${fmtMinutes(minutes)} on ${issue.key}`)
        if (get().open?.id === issue.id) get().openIssue(issue)
        return true
      } catch (e) { fail(e); return false }
    },

    async assign(issue) {
      try {
        await api.call('updateIssue', issue, { assignToMe: true })
        get().toast(`Assigned ${issue.key} to you`)
        get().refresh(true)
      } catch (e) { fail(e) }
    },

    async toggleFocus(issue) {
      const f = get().settings?.focus
      try {
        if (f?.issueId === issue.id && f.connectionId === issue.connectionId) return await get().stopFocus(true)
        set({ settings: await api.call('startFocus', issue) })
        get().toast(`Focusing on ${issue.key}`)
        get().refresh(true)
      } catch (e) { fail(e) }
    },

    async stopFocus(log) {
      try { set({ settings: await api.call('stopFocus', log && !!get().settings?.automations.stopLogs) }) }
      catch (e) { fail(e) }
    },

    async createIssue(draft) {
      const b = pinned()
      if (!b) { get().toast('Pin a board first, so the issue has somewhere to go.', 'warn'); return false }
      try {
        const issue = await api.call('createIssue', b.connectionId, b.id, draft)
        get().toast(`Created ${issue.key}`)
        await get().refresh(true)
        set({ selectedId: issue.id })
        return true
      } catch (e) { fail(e); get().refresh(true); return false }
    },

    async runCatchup(instruction) {
      set({ catchupRunning: true, catchupError: '', view: 'catchup', overlay: null })
      try {
        const result = await api.call('runCatchup', instruction)
        // Asking adds to the pile; a fresh run replaces whatever was still pending.
        const kept = instruction ? (get().catchup?.proposals ?? []) : (get().catchup?.proposals ?? []).filter((p) => p.state === 'filed')
        set({ catchup: { ...result, proposals: [...result.proposals, ...kept] }, catchupRunning: false, cursor: 0 })
      } catch (e: any) {
        set({ catchupRunning: false, catchupError: e.message })
      }
    },

    setCursor: (cursor) => set({ cursor }),

    editProposal(id, patch) {
      const c = get().catchup
      if (c) set({ catchup: { ...c, proposals: c.proposals.map((p) => (p.id === id ? { ...p, ...patch } : p)) } })
    },

    async decide(id, verdict) {
      const p = get().catchup?.proposals.find((x) => x.id === id)
      if (!p || p.state === 'filed') return
      if (verdict === 'void') return get().editProposal(id, { state: p.state === 'void' ? 'pending' : 'void' })
      const done = await api.call('applyProposal', p)
      get().editProposal(id, done)
      if (done.state === 'failed') get().toast(done.error ?? 'That could not be filed.', 'warn')
      else get().refresh(true)
    },

    async fileAll() {
      for (const p of get().catchup?.proposals.filter((p) => p.state === 'pending') ?? []) await get().decide(p.id, 'file')
    }
  }
})
