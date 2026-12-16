const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('justType', {
  onDictationShortcut(callback) {
    const listener = () => callback();
    ipcRenderer.on('dictation:shortcut', listener);
    return () => ipcRenderer.removeListener('dictation:shortcut', listener);
  },
  onOpenSettings(callback) {
    const listener = () => callback();
    ipcRenderer.on('settings:open', listener);
    return () => ipcRenderer.removeListener('settings:open', listener);
  },
  getRecognitionMode() {
    return ipcRenderer.invoke('recognition:get');
  },
  setRecognitionMode(mode) {
    return ipcRenderer.invoke('recognition:set', mode);
  },
  getShortcut() {
    return ipcRenderer.invoke('shortcut:get');
  },
  setShortcut(accelerator) {
    return ipcRenderer.invoke('shortcut:set', accelerator);
  }
});
