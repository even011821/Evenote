const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld('evennote', {
  getState: () => invoke('notes:get-state'),
  rescanVault: () => invoke('vault:rescan'),
  chooseVault: () => invoke('vault:choose'),
  createNote: (payload) => invoke('notes:create', payload),
  readNote: (id) => invoke('notes:read', { id }),
  saveNote: (id, markdown) => invoke('notes:save', { id, markdown }),
  deleteNote: (id) => invoke('notes:delete', { id }),
  setNoteTags: (id, tagIds) => invoke('notes:set-tags', { id, tagIds }),
  searchNotes: (query) => invoke('notes:search', { query }),
  exportNote: (id, type) => invoke('notes:export', { id, type }),
  openNoteWindow: (id) => invoke('notes:open-window', { id }),
  revealNote: (id) => invoke('notes:reveal', { id }),
  createTag: (payload) => invoke('tags:create', payload),
  updateTag: (payload) => invoke('tags:update', payload),
  deleteTag: (id) => invoke('tags:delete', { id }),
  importImage: (noteId) => invoke('assets:import-image', { noteId }),
  importImagePath: (noteId, filePath) => invoke('assets:import-image-path', { noteId, path: filePath }),
  onNewNoteRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:new-note', listener);
    return () => ipcRenderer.removeListener('app:new-note', listener);
  },
  onSaveRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:save-note', listener);
    return () => ipcRenderer.removeListener('app:save-note', listener);
  },
  onSelectAllRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:select-all', listener);
    return () => ipcRenderer.removeListener('app:select-all', listener);
  },
  onChooseVaultRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:choose-vault', listener);
    return () => ipcRenderer.removeListener('app:choose-vault', listener);
  },
  onVaultChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('vault:changed', listener);
    return () => ipcRenderer.removeListener('vault:changed', listener);
  }
});
