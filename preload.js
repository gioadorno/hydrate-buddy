const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('buddy', {
  done: (kind) => ipcRenderer.send('action', { type: 'done', kind }),
  snooze: (kind) => ipcRenderer.send('action', { type: 'snooze', kind }),
  menu: () => ipcRenderer.send('menu'),
  hide: () => ipcRenderer.send('hide'),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.invoke('drag-end'), // resolves true if it actually moved
  setLocked: (v) => ipcRenderer.send('set-locked', v),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onNudge: (cb) => ipcRenderer.on('nudge', (_e, n) => cb(n)),
  onCelebrate: (cb) => ipcRenderer.on('celebrate', (_e, c) => cb(c)),
});
