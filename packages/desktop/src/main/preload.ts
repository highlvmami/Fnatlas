import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('fnatlas', {
  invoke: (method: string, ...args: unknown[]) => ipcRenderer.invoke('api', method, args),
  // Yalnızca kullanıcının gerçekten sürüklediği dosyanın yolu bulunabilir.
  openDropped: (file: File) => ipcRenderer.invoke('dropped', webUtils.getPathForFile(file)),
  on: (cb: (e: unknown) => void) => void ipcRenderer.on('event', (_e, data) => cb(data)),
});
