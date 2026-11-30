import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('crReplay', {
  selectAndExtractFrames: (intervalSeconds: number) => ipcRenderer.invoke('replay:select-and-extract', intervalSeconds),
  getFrame: (sessionId: string, fileName: string) => ipcRenderer.invoke('replay:read-frame', sessionId, fileName)
});
