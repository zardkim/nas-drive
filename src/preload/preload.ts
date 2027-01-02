import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, Bridge, Command, Staged, State } from '../shared/api.ts'

const NAMES = ['state', 'shown', 'setSettings', 'connect', 'cloudLogin', 'cancelLogin', 'reconnect', 'removeConnection', 'list', 'cached', 'mkdir', 'rename', 'existing', 'pickUpload', 'pickDownload', 'upload', 'download', 'transfer', 'remove', 'openOutside', 'reveal', 'realPath', 'copyText', 'cancelJob', 'retryJob', 'removeJob', 'revealJob', 'clearJobs', 'search', 'buildIndex', 'duplicates', 'savedDuplicates', 'openDuplicates', 'pruneDuplicates', 'forgetDuplicates', 'stopIndex', 'media', 'mediaInfo', 'docPreview', 'archive', 'diagnose', 'space', 'discoverNas', 'about', 'openLink', 'checkUpdate', 'runUpdate', 'setAutoStart', 'pickDownloadFolder', 'exportNas', 'pickImport', 'importNas'] as const satisfies (keyof Api)[]
// 새 기능을 Api에 넣고 여기에 빠뜨리면 컴파일하지 않는다
const everything: Exclude<keyof Api, (typeof NAMES)[number]> extends never ? true : never = true
void everything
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
