import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('crReplay', {
  selectAndExtractFrames: () => ipcRenderer.invoke('replay:select-and-extract')
});
