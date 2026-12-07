import { contextBridge, ipcRenderer } from 'electron'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? ''

contextBridge.exposeInMainWorld('docket', {
  async call(method: string, ...args: unknown[]) {
    const res = await ipcRenderer.invoke('api', method, ...args)
    if (!res.ok) throw new Error(res.error)
    return res.value
  },
  on(event: string, cb: (payload: unknown) => void) {
    const handler = (_e: unknown, name: string, payload: unknown) => { if (name === event) cb(payload) }
    ipcRenderer.on('event', handler)
    return () => ipcRenderer.removeListener('event', handler)
  },
  window: new URLSearchParams(location.search).get('window') === 'capture' ? 'capture' : 'main',
  initialView: arg('docket-view')
})
