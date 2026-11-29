import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('crReplay', {
  selectAndExtractFrames: () => ipcRenderer.invoke('replay:select-and-extract'),
  getFrame: (sessionId: string, fileName: string) => ipcRenderer.invoke('replay:read-frame', sessionId, fileName)
});
