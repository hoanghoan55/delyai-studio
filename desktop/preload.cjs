const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('motionDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  // Điều khiển cửa sổ Frameless
  minimize: () => ipcRenderer.invoke('desktop:window-minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:window-toggle-maximize'),
  close: () => ipcRenderer.invoke('desktop:window-close'),
  getWindowState: () => ipcRenderer.invoke('desktop:window-state'),
  toggleDevTools: () => ipcRenderer.invoke('desktop:toggle-devtools'),
  onWindowStateChange: (cb) => {
    const handler = (_ev, state) => cb(state);
    ipcRenderer.on('desktop:window-state', handler);
    return () => ipcRenderer.removeListener('desktop:window-state', handler);
  },
  // Hộp thoại Lưu File & Thư mục Native OS
  saveVideoBuffer: (opts) => ipcRenderer.invoke('desktop:save-video-buffer', opts),
  exportProjectMp4: (opts) => ipcRenderer.invoke('desktop:export-project-mp4', opts),
  openProjectFolder: (opts) => ipcRenderer.invoke('desktop:open-project-folder', opts),
  openProjectMp4: (opts) => ipcRenderer.invoke('desktop:open-project-mp4', opts),
  notify: (opts) => ipcRenderer.invoke('desktop:notify', opts),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),
  focusWindow: () => ipcRenderer.invoke('desktop:focus-window'),
  startExternalAuth: (opts) => ipcRenderer.invoke('desktop:start-external-auth', opts),
  cancelExternalAuth: () => ipcRenderer.invoke('desktop:cancel-external-auth'),
  setAuthToken: (token) => ipcRenderer.invoke('desktop:set-auth-token', token),
  consumeOAuthHandoff: () => ipcRenderer.invoke('desktop:consume-oauth-handoff'),
  onOAuthHandoff: (cb) => {
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on('desktop:oauth-handoff', handler);
    return () => ipcRenderer.removeListener('desktop:oauth-handoff', handler);
  },
  getUpdateState: () => ipcRenderer.invoke('desktop:get-update-state'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-for-updates'),
  startUpdate: () => ipcRenderer.invoke('desktop:start-update'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  reloadApp: () => ipcRenderer.invoke('desktop:reload-app'),
  restartApp: () => ipcRenderer.invoke('desktop:restart-app'),
  onUpdateStatus: (cb) => {
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },
  // Quay màn hình trang web ngầm (offscreen GPU, không mở cửa sổ Chrome)
  captureWebTargetStart: (opts) => ipcRenderer.invoke('desktop:capture-web-start', opts),
  onCaptureWebFrame: (cb) => {
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on('desktop:capture-web-frame', handler);
    return () => ipcRenderer.removeListener('desktop:capture-web-frame', handler);
  },
  ackCaptureWebFrame: (sessionId, frameIndex) => ipcRenderer.send('desktop:capture-web-ack', { sessionId, frameIndex }),
});
