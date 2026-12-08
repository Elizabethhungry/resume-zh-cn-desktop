const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resume', {
  load: () => ipcRenderer.invoke('draft:load'),
  save: draft => ipcRenderer.invoke('draft:save', draft),
  preview: draft => ipcRenderer.invoke('pdf:preview', draft),
  exportPdf: (id, draft) => ipcRenderer.invoke('pdf:export', id, draft),
});
