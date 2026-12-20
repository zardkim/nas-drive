import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, Bridge, Command, Staged, State } from '../shared/api.ts'

const NAMES = ['state', 'setSettings', 'connect', 'reconnect', 'removeConnection', 'list', 'mkdir', 'rename', 'existing', 'pickUpload', 'pickDownload', 'upload', 'download', 'transfer', 'remove', 'openOutside', 'reveal', 'realPath', 'copyText', 'cancelJob', 'retryJob', 'removeJob', 'revealJob', 'clearJobs', 'search', 'buildIndex', 'stopIndex', 'media', 'mediaInfo', 'docPreview', 'diagnose', 'about', 'openLink', 'checkUpdate', 'runUpdate', 'setAutoStart', 'pickDownloadFolder', 'exportNas', 'pickImport', 'importNas'] as const satisfies (keyof Api)[]
async function call(name: string, ...args: unknown[]): Promise<unknown> {
  const r = (await ipcRenderer.invoke('api', name, ...args)) as { value?: unknown; error?: string }
  if (r.error !== undefined) throw new Error(r.error)
  return r.value
}
const bridge = {
  ...Object.fromEntries(NAMES.map((n) => [n, (...a: unknown[]) => call(n, ...a)])),
  platform: process.platform,
  stageFiles: (files: File[]) => call('stagePaths', files.map((f) => webUtils.getPathForFile(f))) as Promise<Staged>,
  onCommand(listener: (name: Command) => void) {
    const on = (_e: unknown, name: Command) => listener(name)
    ipcRenderer.on('command', on)
    return () => void ipcRenderer.off('command', on)
  },
  onState(listener: (s: State) => void) {
    const on = (_e: unknown, s: State) => listener(s)
    ipcRenderer.on('state', on)
    return () => void ipcRenderer.off('state', on)
  },
} as Bridge
contextBridge.exposeInMainWorld('nas', bridge)
