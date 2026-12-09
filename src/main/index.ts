import { app, BrowserWindow, dialog, globalShortcut, ipcMain, nativeImage, Notification, screen, shell, Tray, Menu } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import trayIcon from '../../resources/trayTemplate@2x.png?asset'
import { hostOf, parseBoardLink } from '@shared/links'
import type { Api, Board, Connection, NewConnection } from '@shared/types'
import * as actions from './actions'
import { complete } from './ai'
import { applyProposal, polish, runCatchup } from './catchup'
import { currentBranch, keysIn, readNotepad, writeNotepad } from './signals'
import { getSecret, getSettings, save, setSecret } from './store'
import { build, forget, remember, tracker } from './trackers'
import { TrackerError } from './trackers/tracker'

if (process.env.DOCKET_USERDATA) app.setPath('userData', process.env.DOCKET_USERDATA)

let main: BrowserWindow | null = null
let capture: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

const preload = join(__dirname, '../preload/index.js')
const load = (win: BrowserWindow, kind: 'main' | 'capture') => {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) win.loadURL(`${dev}?window=${kind}`)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: kind } })
}

function createMain(): void {
  main = new BrowserWindow({
    width: 1360, height: 860, minWidth: 940, minHeight: 600,
    show: false, backgroundColor: '#14162B', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 17 },
    webPreferences: { preload, sandbox: false, additionalArguments: [`--docket-view=${process.env.DOCKET_VIEW ?? ''}`] }
  })
  load(main, 'main')
  // Screenshot runs stay off-screen so they don't steal focus or pick up stray clicks.
  main.once('ready-to-show', () => { if (!process.env.DOCKET_SHOT) main?.show() })
  main.on('close', (e) => {
    // Keep running in the menu bar so the capture hotkey and focus timer survive closing the window.
    if (!quitting && process.platform === 'darwin') { e.preventDefault(); main?.hide() }
  })
  main.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  const shot = process.env.DOCKET_SHOT
  if (shot && process.env.DOCKET_SHOT_WINDOW !== 'capture') {
    main.webContents.once('did-finish-load', () => setTimeout(async () => {
      // Test hook: drive the UI with a script, then wait for it to settle before the picture.
      if (process.env.DOCKET_EVAL) {
        console.log('eval:', await main!.webContents.executeJavaScript(process.env.DOCKET_EVAL).catch((e) => `failed ${e}`))
        await new Promise((r) => setTimeout(r, Number(process.env.DOCKET_EVAL_WAIT ?? 800)))
      }
      writeFileSync(shot, (await main!.webContents.capturePage()).toPNG())
      quitting = true
      app.quit()
    }, Number(process.env.DOCKET_SHOT_DELAY ?? 2500)))
  }
}

function createCapture(): void {
  capture = new BrowserWindow({
    // A panel can float over full-screen apps without the app giving up its Dock icon.
    type: 'panel',
    width: 680, height: 430, show: false, frame: false, transparent: true, resizable: false, alwaysOnTop: true,
    skipTaskbar: true, fullscreenable: false, hasShadow: false,
    webPreferences: { preload, sandbox: false, additionalArguments: ['--docket-view='] }
  })
  // Without skipTransformProcessType, Electron turns the whole app into a menu-bar-only agent: no Dock icon, no ⌘Tab.
  capture.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  capture.setAlwaysOnTop(true, 'floating')
  load(capture, 'capture')
  capture.on('blur', () => { if (!process.env.DOCKET_SHOT) capture?.hide() })
  capture.on('close', (e) => { if (!quitting) { e.preventDefault(); capture?.hide() } })
  const shot = process.env.DOCKET_SHOT
  if (shot && process.env.DOCKET_SHOT_WINDOW === 'capture') {
    capture.webContents.once('did-finish-load', () => {
      toggleCapture()
      setTimeout(async () => { writeFileSync(shot, (await capture!.webContents.capturePage()).toPNG()); quitting = true; app.quit() }, 2500)
    })
  }
}

function toggleCapture(): void {
  if (!capture) return
  if (capture.isVisible()) return capture.hide()
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const [w] = capture.getSize()
  capture.setPosition(Math.round(workArea.x + (workArea.width - w) / 2), Math.round(workArea.y + workArea.height * 0.2))
  capture.show()
  capture.focus()
  capture.webContents.send('event', 'capture-shown')
}

function showMain(view?: string): void {
  if (!main) createMain()
  main!.show()
  main!.focus()
  if (view) main!.webContents.send('event', 'navigate', view)
}

function registerHotkey(): string | null {
  globalShortcut.unregisterAll()
  const key = getSettings().captureHotkey
  if (!key) return null
  try {
    if (!globalShortcut.register(key, toggleCapture)) return `${key} is already taken by another app. Pick a different shortcut.`
  } catch {
    return `"${key}" isn't a valid shortcut. Use a form like Alt+Shift+J.`
  }
  return null
}

function refreshTray(): void {
  if (!tray) return
  const f = getSettings().focus
  if (f) {
    const m = Math.floor((Date.now() - f.startedAt) / 60_000)
    tray.setTitle(` ${f.issueKey} ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)
  } else tray.setTitle('')
  tray.setContextMenu(Menu.buildFromTemplate([
    ...(f ? [{ label: `${f.issueKey} ${f.title}`.slice(0, 60), enabled: false }, { label: 'Stop focus and log time', click: () => actions.stopFocus(true) }, { label: 'Stop without logging', click: () => actions.stopFocus(false) }, { type: 'separator' as const }] : []),
    { label: 'Capture', accelerator: getSettings().captureHotkey || undefined, click: toggleCapture },
    { label: 'Catch up', click: () => showMain('catchup') },
    { label: 'Open Docket', click: () => showMain() },
    { type: 'separator' },
    { label: 'Quit Docket', click: () => { quitting = true; app.quit() } }
  ]))
}

// ---- Background automations -------------------------------------------------

let nudgedOn = ''
const branches = new Map<string, string>()

async function tick(): Promise<void> {
  refreshTray()
  const s = getSettings()
  const now = new Date()
  const day = now.toDateString()
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  if (s.automations.nudge && s.boards.length && now.getDay() >= 1 && now.getDay() <= 5 && hhmm === s.automations.nudgeTime && nudgedOn !== day) {
    nudgedOn = day
    const n = new Notification({ title: 'Catch up on today', body: 'Review what the day left behind and file it before you close the laptop.' })
    n.on('click', () => showMain('catchup'))
    n.show()
  }
  if (!s.automations.gitFocus) return
  for (const repo of s.repos) {
    const branch = await currentBranch(repo)
    const before = branches.get(repo)
    branches.set(repo, branch)
    // Only react to a checkout that happens while the app is running.
    if (before === undefined || before === branch) continue
    const key = keysIn(branch.toUpperCase())[0]
    if (!key || s.focus?.issueKey === key) continue
    for (const c of s.connections.filter((c) => c.provider !== 'trello')) {
      const board = s.boards.find((b) => b.connectionId === c.id && b.projectKey === key.split('-')[0])
      const issue = await tracker(c.id).getIssue(key, board?.id).catch(() => null)
      if (!issue) continue
      await actions.startFocus(issue)
      new Notification({ title: `Focusing on ${key}`, body: `Checked out ${branch}. ${issue.title}` }).show()
      break
    }
  }
}

// ---- The API the windows call -----------------------------------------------

const linkFits = (link: NonNullable<ReturnType<typeof parseBoardLink>>, c: Connection): boolean =>
  c.provider === link.provider && (link.provider === 'trello' || hostOf(c.site) === link.host)
const linkHome = (link: NonNullable<ReturnType<typeof parseBoardLink>>): string => (link.provider === 'trello' ? 'Trello' : link.host)

const api: { [K in keyof Api]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Promise<ReturnType<Api[K]>> } = {
  getSettings: () => getSettings(),

  async addConnection(c: NewConnection) {
    const s = getSettings()
    if (c.provider === 'demo' && s.connections.some((x) => x.provider === 'demo')) throw new Error('The demo workspace is already connected.')
    let site = (c.site ?? '').trim()
    if (c.provider === 'jira') {
      if (!site || !c.email?.trim() || !c.token?.trim()) throw new Error('Enter your Jira site, email and API token.')
      if (!/^https?:\/\//.test(site)) site = `https://${site}`
      site = new URL(site).origin
    }
    if (c.provider === 'trello' && (!c.key?.trim() || !c.token?.trim())) throw new Error('Enter your Trello API key and token.')
    const conn: Connection = {
      id: c.provider === 'demo' ? 'demo' : `${c.provider}-${Date.now().toString(36)}`,
      provider: c.provider,
      name: c.provider === 'jira' ? new URL(site).hostname.replace('.atlassian.net', '') : c.provider === 'trello' ? 'Trello' : 'Demo workspace',
      site: site || undefined,
      email: c.email?.trim()
    }
    // Prove the credentials work before anything is saved.
    const t = build(conn, { token: c.token?.trim(), key: c.key?.trim() })
    conn.user = await t.me()
    if (c.token) setSecret(`conn:${conn.id}:token`, c.token.trim())
    if (c.key) setSecret(`conn:${conn.id}:key`, c.key.trim())
    remember(conn.id, t)
    s.connections.push(conn)
    save()
    return conn
  },

  removeConnection(id) {
    const s = getSettings()
    s.connections = s.connections.filter((c) => c.id !== id)
    s.boards = s.boards.filter((b) => b.connectionId !== id)
    if (s.focus?.connectionId === id) s.focus = null
    setSecret(`conn:${id}:token`, undefined)
    setSecret(`conn:${id}:key`, undefined)
    forget(id)
    return save()
  },

  async listBoards(connectionId, query) {
    const link = query ? parseBoardLink(query) : null
    if (!link) return tracker(connectionId).listBoards(query?.trim() || undefined)
    const conn = getSettings().connections.find((c) => c.id === connectionId)
    if (!conn || !linkFits(link, conn)) throw new TrackerError(`That link is for ${linkHome(link)}, not this connection.`)
    return { boards: [await tracker(connectionId).getBoard(link.boardId)], more: false }
  },

  async openBoardLink(url) {
    const link = parseBoardLink(url)
    if (!link) throw new TrackerError("That doesn't look like a link to a Jira or Trello board.")
    const s = getSettings()
    const conns = s.connections.filter((c) => linkFits(link, c))
    if (!conns.length) throw new TrackerError(`That board is on ${linkHome(link)}, which isn't connected yet. Add it in Settings first.`)
    let board: Board | undefined
    let failure: unknown
    for (const c of conns) {
      try { board = await tracker(c.id).getBoard(link.boardId); break } catch (e) { failure = e }
    }
    if (!board) throw failure
    const same = (b: Board) => b.id === board.id && b.connectionId === board.connectionId
    if (!s.boards.some(same)) { s.boards.push(board); save() }
    return { settings: getSettings(), index: getSettings().boards.findIndex(same) }
  },

  setPinnedBoards(boards) { getSettings().boards = boards; return save() },
  loadBoard: (c, b) => actions.loadBoard(c, b),
  async myIssues() {
    const s = getSettings()
    const lists = await Promise.all(s.connections.map((c) => tracker(c.id).myIssues()))
    // Search results don't know about boards; attach one so moves and focus work from this list.
    return lists.flat().map((i) => i.boardId ? i : { ...i, boardId: s.boards.find((b) => b.connectionId === i.connectionId && b.projectKey && i.key.startsWith(b.projectKey + '-'))?.id })
  },
  getIssue: (c, id, boardId) => tracker(c).getIssue(id, boardId),
  moveIssue: (issue, columnId) => actions.moveIssue(issue, columnId),
  addComment: (issue, body) => actions.addComment(issue, body),
  logWork: (issue, minutes, note) => actions.logWork(issue, minutes, note),
  createIssue: (c, b, draft) => actions.createIssue(c, b, draft),
  updateIssue: (issue, patch) => tracker(issue.connectionId).update(issue.id, patch, issue.boardId),

  saveTemplates(t) { getSettings().templates = t; return save() },
  saveAutomations(a) { getSettings().automations = a; return save() },
  saveAi(patch) {
    const s = getSettings()
    if (patch.provider) s.ai.provider = patch.provider
    if (patch.models) Object.assign(s.ai.models, patch.models)
    for (const [name, value] of Object.entries(patch.keys ?? {})) {
      setSecret(`ai:${name}`, value || undefined)
      s.ai.hasKey[name as 'anthropic'] = !!getSecret(`ai:${name}`)
    }
    return save()
  },
  async testAi() {
    const reply = await complete('You are checking that a connection works. Reply with exactly this JSON object and nothing else: {"ok": true}', 'Connection check.')
    if (!reply.includes('ok')) throw new Error(`The provider answered, but not as expected: ${reply.slice(0, 120)}`)
    return 'Connected. The provider answered.'
  },
  saveSources(patch) {
    const s = getSettings()
    if (patch.notesDir !== undefined) s.notesDir = patch.notesDir
    if (patch.repos) s.repos = patch.repos
    if (patch.captureHotkey !== undefined) {
      const before = s.captureHotkey
      s.captureHotkey = patch.captureHotkey.trim()
      const problem = registerHotkey()
      if (problem) { s.captureHotkey = before; registerHotkey(); throw new Error(problem) }
    }
    refreshTray()
    return save()
  },
  async pickFolder() {
    const r = await dialog.showOpenDialog(main!, { properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  },

  startFocus: (issue) => actions.startFocus(issue),
  stopFocus: (log) => actions.stopFocus(log),
  readNotepad: () => readNotepad(),
  writeNotepad: (text) => writeNotepad(text),
  runCatchup: (instruction) => runCatchup(instruction),
  applyProposal: (p) => applyProposal(p),
  polish: (rough, template) => polish(rough, template),
  openExternal(url) { if (/^https?:\/\//.test(url)) shell.openExternal(url) },
  hideCapture() { capture?.hide() },
  showMain: (view) => showMain(view)
}

if (!app.requestSingleInstanceLock() && !process.env.DOCKET_SHOT) app.quit()
else {
  app.on('second-instance', () => showMain())
  app.whenReady().then(() => {
    ipcMain.handle('api', async (_e, method: keyof Api, ...args: unknown[]) => {
      try {
        if (!(method in api)) throw new Error(`Unknown request: ${String(method)}`)
        return { ok: true, value: await (api[method] as (...a: unknown[]) => unknown)(...args) }
      } catch (e: any) {
        return { ok: false, error: e?.message ?? String(e) }
      }
    })
    actions.onEmit((event, payload) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('event', event, payload)
      refreshTray()
    })
    createMain()
    createCapture()
    if (!process.env.DOCKET_SHOT) {
      // The file is the @2x bitmap; declare its scale so macOS draws it at 18pt and tints it for light and dark menu bars.
      const icon = nativeImage.createEmpty()
      icon.addRepresentation({ scaleFactor: 2, buffer: readFileSync(trayIcon) })
      icon.setTemplateImage(true)
      tray = new Tray(icon)
      refreshTray()
      registerHotkey()
      setInterval(() => tick().catch(() => {}), 20_000)
    }
    app.on('activate', () => showMain())
  })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
