import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('crReplay', {
  selectAndExtractFrames: (intervalSeconds: number) => ipcRenderer.invoke('replay:select-and-extract', intervalSeconds),
  getFrame: (sessionId: string, fileName: string) => ipcRenderer.invoke('replay:read-frame', sessionId, fileName)
});

contextBridge.exposeInMainWorld('crDataset', {
  hashFrame: (sessionId: string, fileName: string) => ipcRenderer.invoke('dataset:hash-frame', sessionId, fileName),
  savePackage: (suggestedName: string, base64: string) => ipcRenderer.invoke('dataset:save-package', suggestedName, base64),
  openPackage: () => ipcRenderer.invoke('dataset:open-package'),
  readStore: () => ipcRenderer.invoke('dataset:read-store'),
  writeStore: (base64: string) => ipcRenderer.invoke('dataset:write-store', base64),
  readSamples: () => ipcRenderer.invoke('dataset:read-samples'),
  writeSamples: (json: string) => ipcRenderer.invoke('dataset:write-samples', json)
});

contextBridge.exposeInMainWorld('crTraining', {
  start: () => ipcRenderer.invoke('training:start')
});

contextBridge.exposeInMainWorld('crDiscovery', {
  youtubeSearch: (apiKey: string, query: unknown, publishedAfter: string) => ipcRenderer.invoke('discovery:youtube-search', apiKey, query, publishedAfter)
});
