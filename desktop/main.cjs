/**
 * Delyai Motion Studio Pro — Native Electron Desktop Application (Main Process)
 * - Frameless Custom Titlebar (giống CapCut PC / Cursor / Premiere)
 * - Native Windows Save As Dialog, Open Folder Dialog, Show Item In Folder
 * - Tự động quản lý tiến trình Backend nội bộ + GPU Hardware Acceleration
 * - Native OS Notification khi xuất video hoàn tất
 */
const { app, BrowserWindow, shell, ipcMain, dialog, Notification, Menu, nativeImage } = require('electron');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { captureWebTargetOffscreen } = require('./web-capture.cjs');

if (process.platform === 'win32') {
  app.setAppUserModelId('site.delyai.studio');
}

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch { /* ignore when updater unavailable in dev */ }

const DESKTOP_AUTH_PORTS = [43134, 43135, 43136];
let authBridgeServer = null;
let pendingExternalAuth = null;
let lastAuthHandoffAt = 0;
let queuedOAuthHandoff = null;
let currentAuthToken = '';
let updaterInitialized = false;
let updateCheckTimer = null;
let userRequestedUpdateInstall = false;
let updateState = {
  status: 'idle',
  appVersion: app.getVersion(),
  availableVersion: null,
  percent: 0,
  message: '',
};

function isLoopbackOriginAllowed(origin = '') {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  } catch { /* ignore */ }
  return false;
}

function getPendingAuth() {
  if (pendingExternalAuth && Date.now() < pendingExternalAuth.expiresAt) return pendingExternalAuth;
  pendingExternalAuth = null;
  return null;
}

function armExternalAuth({ challenge = '', serverOrigin = '' } = {}) {
  pendingExternalAuth = {
    challenge: String(challenge || ''),
    serverOrigin: String(serverOrigin || ''),
    expiresAt: Date.now() + 10 * 60_000,
  };
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  if (typeof app.focus === 'function') {
    try { app.focus({ steal: true }); } catch { /* ignore */ }
  }
  if (typeof mainWindow.moveTop === 'function') {
    try { mainWindow.moveTop(); } catch { /* ignore */ }
  }
  mainWindow.focus();
  mainWindow.setAlwaysOnTop(true);
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
  }, 900);
  return true;
}

function deliverOAuthHandoff(payload) {
  if (!payload || (!payload.errorDescription && !payload.token)) return;
  if (payload.token) currentAuthToken = String(payload.token).trim();
  queuedOAuthHandoff = payload;
  lastAuthHandoffAt = Date.now();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoadingMainFrame()) {
    mainWindow.webContents.send('desktop:oauth-handoff', payload);
  }
}

function handleProtocolUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.toLowerCase().startsWith('delyai://')) return false;
  focusMainWindow();
  try {
    const normalized = rawUrl.replace(/^delyai:\/\//i, 'https://delyai.local/');
    const u = new URL(normalized);
    const errorDescription = u.searchParams.get('error_description') || u.searchParams.get('google_error') || '';
    if (errorDescription) {
      pendingExternalAuth = null;
      deliverOAuthHandoff({ errorDescription });
    }
  } catch { /* ignore */ }
  return true;
}

function handleAuthBridgeRequest(req, res) {
  const origin = String(req.headers.origin || '');
  if (isLoopbackOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqPath = String(req.url || '/').split('?')[0];

  if (reqPath === '/auth-pending' && req.method === 'GET') {
    const pending = getPendingAuth();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      desktopApp: true,
      pending: Boolean(pending),
      serverOrigin: pending?.serverOrigin || '',
      appOrigin: baseServerUrl,
    }));
    return;
  }

  if (reqPath === '/auth-focus' && req.method === 'POST') {
    const allowed = Boolean(getPendingAuth()) || (Date.now() - lastAuthHandoffAt < 120_000);
    if (allowed) focusMainWindow();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, focused: allowed }));
    return;
  }

  if (reqPath === '/auth-complete' && req.method === 'POST') {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total <= 32768) chunks.push(c);
    });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { body = {}; }
      const token = String(body.token || '');
      const user = body.user || null;
      const errorDescription = String(body.errorDescription || '');
      if (!token && !errorDescription) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Missing OAuth payload' }));
        return;
      }
      pendingExternalAuth = null;
      focusMainWindow();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      deliverOAuthHandoff({ token, user, errorDescription });
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: false }));
}

function startAuthBridgeServer() {
  if (!authBridgeServer) {
    const server = http.createServer(handleAuthBridgeRequest);
    let portIdx = 0;
    const tryListen = () => {
      if (portIdx >= DESKTOP_AUTH_PORTS.length) return;
      const port = DESKTOP_AUTH_PORTS[portIdx++];
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE') tryListen();
      });
      server.listen(port, '127.0.0.1', () => {
        authBridgeServer = server;
      });
    };
    tryListen();
  }
}

// Tối ưu GPU Hardware Acceleration cho Canvas 60fps & WebCodecs
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-accelerated-video-decode');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization,VaapiVideoDecoder');

let mainWindow = null;
let serverProc = null;
const ROOT_DIR = path.resolve(__dirname, '..');

function loadDesktopConfig() {
  const cfgPath = path.join(__dirname, 'config.json');
  try {
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch { /* ignore */ }
  return { mode: 'local', cloudServerUrl: '', localPort: 3134 };
}

function getExportsDir() {
  if (process.env.EXPORTS_DIR) return path.resolve(process.env.EXPORTS_DIR);
  let videosDir = '';
  try { videosDir = app.getPath('videos'); } catch { /* ignore */ }
  if (!videosDir) videosDir = path.join(os.homedir(), 'Videos');
  return path.join(videosDir, 'Delyai Studio');
}

function cleanExportMp4Name(meta, projectId, fallbackTitle = '') {
  const existing = String(meta?.render?.exportFile || '').trim();
  if (existing && /\.mp4$/i.test(existing) && !existing.includes('/') && !existing.includes('\\') && !/[<>:"|?*\x00-\x1F]/.test(existing)) {
    return existing;
  }
  const raw = (
    String(fallbackTitle || meta?.title || meta?.brief || projectId || 'delyai-video')
      .normalize('NFC')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim()
      .slice(0, 72) || 'delyai-video'
  );
  const shortId = String(projectId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  return shortId && !raw.includes(shortId) ? `${raw} (${shortId}).mp4` : `${raw}.mp4`;
}

function resolveDesktopExportMp4({ projectId = '', title = '', exportFile = '', filePath = '' } = {}) {
  const exportsDir = getExportsDir();
  fs.mkdirSync(exportsDir, { recursive: true });
  if (filePath && fs.existsSync(String(filePath))) {
    return { dir: path.dirname(String(filePath)), filePath: String(filePath), exists: true };
  }
  if (!projectId) {
    return { dir: exportsDir, filePath: null, exists: false };
  }
  const projDir = path.join(ROOT_DIR, 'projects', String(projectId));
  let meta = null;
  try {
    const metaPath = path.join(projDir, 'meta.json');
    if (fs.existsSync(metaPath)) meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch { /* ignore */ }
  const preferredName = exportFile || cleanExportMp4Name(meta, projectId, title);
  const dest = path.join(exportsDir, path.basename(preferredName));
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    return { dir: exportsDir, filePath: dest, exists: true };
  }
  const srcMp4 = path.join(projDir, 'out.mp4');
  if (fs.existsSync(srcMp4) && fs.statSync(srcMp4).size > 0) {
    fs.copyFileSync(srcMp4, dest);
    return { dir: exportsDir, filePath: dest, exists: true };
  }
  return { dir: exportsDir, filePath: dest, exists: false };
}

const desktopCfg = loadDesktopConfig();
const PORT = String(process.env.PORT || desktopCfg.localPort || '3134');
const desktopMode = String(process.env.DESKTOP_MODE || desktopCfg.mode || 'local').trim().toLowerCase();
const isCloudMode = desktopMode === 'cloud' && Boolean(process.env.DESKTOP_SERVER_URL || desktopCfg.cloudServerUrl);
const baseServerUrl = String(
  process.env.DESKTOP_SERVER_URL
  || (isCloudMode ? desktopCfg.cloudServerUrl : `http://localhost:${PORT}`)
).trim().replace(/\/+$/, '');
const APP_URL = `${baseServerUrl}/?desktop=1`;

async function ensureBackendRunning() {
  if (isCloudMode) {
    return true;
  }
  try {
    const res = await fetch(`http://localhost:${PORT}/api/config`);
    if (res.ok) return true;
  } catch {
    // Server chưa bật -> Tự khởi chạy Node backend nội bộ
  }
  const nodeBin = process.env.NODE_BINARY || 'node';
  serverProc = spawn(nodeBin, [path.join(ROOT_DIR, 'bin', 'motion-agent.mjs'), 'serve'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT,
      EXPORTS_DIR: getExportsDir(),
      TTS_URL: process.env.TTS_URL || 'http://127.0.0.1:8123',
      TTS_VIENEU_URL: process.env.TTS_VIENEU_URL || 'http://127.0.0.1:8123',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const res = await fetch(`http://localhost:${PORT}/api/config`);
      if (res.ok) return true;
    } catch { /* wait */ }
  }
  return false;
}

function loadAppIcon() {
  const candidates = process.platform === 'win32'
    ? [path.join(__dirname, 'icon.ico'), path.join(__dirname, 'icon.png')]
    : [path.join(__dirname, 'icon.png'), path.join(__dirname, 'icon.ico')];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const img = nativeImage.createFromPath(file);
      if (img && !img.isEmpty()) return img;
    } catch { /* try next candidate */ }
  }
  return path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const appIcon = loadAppIcon();

  mainWindow = new BrowserWindow({
    width: 1540,
    height: 940,
    minWidth: 1120,
    minHeight: 700,
    title: 'Delyai Motion Studio Pro — Desktop App',
    icon: appIcon,
    backgroundColor: '#0c0d10',
    frame: false, // Frameless chuẩn Desktop hiện đại (CapCut PC / Cursor)
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // Giữ 100% tốc độ render khi thu nhỏ xuống Taskbar
    },
  });

  if (process.platform !== 'darwin' && appIcon && typeof appIcon !== 'string') {
    try { mainWindow.setIcon(appIcon); } catch { /* ignore */ }
  }

  // Tối ưu User-Agent chuẩn Chrome để tránh lỗi 403 Google Disallowed User Agent khi đăng nhập Google OAuth
  try {
    const rawUa = mainWindow.webContents.getUserAgent();
    const cleanUa = rawUa.replace(/Electron\/[0-9\.]+\s?/, '');
    mainWindow.webContents.setUserAgent(cleanUa);
  } catch { /* ignore */ }

  mainWindow.once('ready-to-show', () => {
    if (process.platform !== 'darwin' && appIcon && typeof appIcon !== 'string') {
      try { mainWindow.setIcon(appIcon); } catch { /* ignore */ }
    }
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
    }, 1200);
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('desktop:window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('desktop:window-state', { maximized: false });
  });

  mainWindow.loadURL(APP_URL);

  const ensureDesktopUrl = (rawUrl) => {
    try {
      const target = new URL(rawUrl);
      const expectedOrigin = new URL(APP_URL).origin;
      if (target.origin === expectedOrigin && target.pathname === '/' && target.searchParams.get('desktop') !== '1') {
        target.searchParams.set('desktop', '1');
        return target.toString();
      }
    } catch { /* ignore */ }
    return null;
  };

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const fixed = ensureDesktopUrl(url);
    if (fixed) {
      event.preventDefault();
      mainWindow.loadURL(fixed);
    }
  });

  mainWindow.webContents.on('did-navigate', (_event, url) => {
    const fixed = ensureDesktopUrl(url);
    if (fixed) mainWindow.loadURL(fixed);
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(validatedURL || APP_URL);
      }
    }, 3000);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
}

// ---- IPC Điều khiển Cửa sổ Native ----
ipcMain.handle('desktop:window-minimize', () => {
  mainWindow?.minimize();
  return { ok: true };
});

ipcMain.handle('desktop:window-toggle-maximize', () => {
  if (!mainWindow) return { maximized: false };
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return { maximized: mainWindow.isMaximized() };
});

ipcMain.handle('desktop:window-close', async () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      await mainWindow.webContents.executeJavaScript('window.__cancelAllActiveJobs && window.__cancelAllActiveJobs()');
    } catch { /* ignore */ }
    mainWindow.close();
  }
  return { ok: true };
});

ipcMain.handle('desktop:window-state', () => ({
  maximized: !!mainWindow?.isMaximized(),
}));

ipcMain.handle('desktop:toggle-devtools', () => {
  mainWindow?.webContents.toggleDevTools();
  return { ok: true };
});

// ---- IPC Lưu File Video Trực Tiếp Vào Thư Mục Videos\Delyai Studio Hoặc Hộp Thoại Native ----
ipcMain.handle('desktop:save-video-buffer', async (_ev, { defaultName = 'video.mp4', buffer, directToExports = false }) => {
  const safeName = path.basename(String(defaultName || 'video.mp4')).replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ').trim() || 'video.mp4';
  const exportsDir = getExportsDir();
  fs.mkdirSync(exportsDir, { recursive: true });
  let filePath = '';
  if (directToExports) {
    filePath = path.join(exportsDir, safeName);
  } else {
    const ext = path.extname(safeName).replace('.', '') || 'mp4';
    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Lưu Video Xuất Từ Delyai Studio Pro',
      defaultPath: path.join(exportsDir, safeName),
      filters: [
        { name: `Video File (.${ext})`, extensions: [ext, 'mp4', 'webm'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (picked.canceled || !picked.filePath) return { saved: false, canceled: true };
    filePath = picked.filePath;
  }
  fs.writeFileSync(filePath, Buffer.from(buffer));
  if (Notification.isSupported()) {
    new Notification({
      title: 'Delyai Studio — Xuất Video Thành Công!',
      body: `Đã lưu tại: ${filePath}`,
    }).show();
  }
  if (!directToExports) shell.showItemInFolder(filePath);
  return { saved: true, filePath };
});

// ---- IPC Sao chép file MP4 đã xuất ra thư mục bất kỳ trên máy ----
ipcMain.handle('desktop:export-project-mp4', async (_ev, { projectId, title, exportFile }) => {
  const exp = resolveDesktopExportMp4({ projectId, title, exportFile });
  const srcMp4 = exp.exists ? exp.filePath : path.join(ROOT_DIR, 'projects', String(projectId || ''), 'out.mp4');
  if (!srcMp4 || !fs.existsSync(srcMp4)) {
    throw new Error('Dự án này chưa có file MP4. Hãy bấm Xuất MP4 trước.');
  }
  const safeName = cleanExportMp4Name(null, projectId, title);
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Lưu File MP4 Ra Máy Tính',
    defaultPath: path.join(getExportsDir(), safeName),
    filters: [{ name: 'MP4 Video (.mp4)', extensions: ['mp4'] }],
  });
  if (canceled || !filePath) return { saved: false, canceled: true };
  fs.copyFileSync(srcMp4, filePath);
  if (Notification.isSupported()) {
    new Notification({
      title: 'Đã lưu MP4 thành công!',
      body: filePath,
    }).show();
  }
  shell.showItemInFolder(filePath);
  return { saved: true, filePath };
});

// ---- IPC Mở thư mục Videos\Delyai Studio (chỉ chứa file MP4, không mở mã nguồn project) ----
ipcMain.handle('desktop:open-project-folder', async (_ev, { projectId, title, exportFile, filePath } = {}) => {
  const exp = resolveDesktopExportMp4({ projectId, title, exportFile, filePath });
  if (exp.exists && exp.filePath) {
    shell.showItemInFolder(exp.filePath);
    return { opened: exp.filePath, hasMp4: true, exportsDir: exp.dir };
  }
  await shell.openPath(exp.dir);
  return { opened: exp.dir, hasMp4: false, exportsDir: exp.dir };
});

ipcMain.handle('desktop:open-project-mp4', async (_ev, { projectId, title, exportFile, filePath } = {}) => {
  const exp = resolveDesktopExportMp4({ projectId, title, exportFile, filePath });
  if (!exp.exists || !exp.filePath) return { ok: false, error: 'Chưa có file MP4.' };
  const errMsg = await shell.openPath(exp.filePath);
  if (errMsg) return { ok: false, error: errMsg };
  return { ok: true, opened: exp.filePath };
});

ipcMain.handle('desktop:notify', (_ev, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title: title || 'Delyai Studio Pro', body: body || '' }).show();
  }
  return { ok: true };
});

ipcMain.handle('desktop:open-external', async (_ev, url) => {
  if (!url) return;
  try {
    const u = new URL(url);
    if (u.pathname.includes('/api/auth/google/start')) {
      armExternalAuth({
        challenge: u.searchParams.get('challenge') || '',
        serverOrigin: u.origin,
      });
    }
  } catch { /* ignore */ }
  await shell.openExternal(url);
});

ipcMain.handle('desktop:start-external-auth', (_ev, opts = {}) => {
  armExternalAuth(opts);
  return { ok: true };
});

ipcMain.handle('desktop:cancel-external-auth', () => {
  pendingExternalAuth = null;
  return { ok: true };
});

ipcMain.handle('desktop:set-auth-token', (_ev, token) => {
  currentAuthToken = String(token || '').trim();
  return { ok: true };
});

ipcMain.handle('desktop:consume-oauth-handoff', () => {
  const payload = queuedOAuthHandoff;
  queuedOAuthHandoff = null;
  return payload;
});

ipcMain.handle('desktop:focus-window', () => {
  focusMainWindow();
  return { ok: true };
});

function broadcastUpdateState(patch = {}) {
  updateState = { ...updateState, ...patch, appVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('desktop:update-status', updateState);
    } catch { /* ignore */ }
  }
  return updateState;
}

function setupAutoUpdater() {
  if (updaterInitialized || !autoUpdater) return;
  updaterInitialized = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdateState({ status: 'checking', message: 'Đang kiểm tra bản cập nhật...' });
  });

  autoUpdater.on('update-available', (info) => {
    const nextVer = info?.version || null;
    if (userRequestedUpdateInstall) {
      broadcastUpdateState({
        status: 'downloading',
        availableVersion: nextVer,
        percent: 0,
        message: 'Đang tải bản cập nhật mới...',
      });
    } else {
      broadcastUpdateState({
        status: 'available',
        availableVersion: nextVer,
        percent: 0,
        message: `Đã có phiên bản ${nextVer ? `v${nextVer}` : 'mới'}. Bấm Cập nhật để tải và khởi động lại.`,
      });
    }
  });

  autoUpdater.on('update-not-available', () => {
    userRequestedUpdateInstall = false;
    broadcastUpdateState({
      status: 'up-to-date',
      availableVersion: null,
      percent: 100,
      message: '',
    });
  });

  autoUpdater.on('download-progress', (prog) => {
    broadcastUpdateState({
      status: 'downloading',
      percent: Number(prog?.percent || 0),
      message: `Đang tải bản cập nhật ${Math.round(Number(prog?.percent || 0))}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const nextVer = info?.version || updateState.availableVersion || null;
    if (userRequestedUpdateInstall) {
      userRequestedUpdateInstall = false;
      broadcastUpdateState({
        status: 'installing',
        availableVersion: nextVer,
        percent: 100,
        message: 'Cập nhật hoàn tất — đang khởi động lại...',
      });
      setTimeout(() => {
        autoUpdater.quitAndInstall(false, true);
      }, 350);
      return;
    }
    broadcastUpdateState({
      status: 'downloaded',
      availableVersion: nextVer,
      percent: 100,
      message: 'Bản cập nhật mới đã sẵn sàng',
    });
    if (Notification.isSupported()) {
      new Notification({
        title: 'Delyai Studio — Đã có bản cập nhật mới',
        body: `Phiên bản ${nextVer ? `v${nextVer} ` : ''}đã sẵn sàng. Bấm nút Cập nhật trên thanh tiêu đề để khởi động lại.`,
      }).show();
    }
  });

  autoUpdater.on('error', (err) => {
    userRequestedUpdateInstall = false;
    broadcastUpdateState({
      status: 'error',
      message: String(err?.message || err || 'Không kiểm tra được cập nhật.'),
    });
  });

  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 5000);
    if (updateCheckTimer) clearInterval(updateCheckTimer);
    updateCheckTimer = setInterval(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 30 * 60 * 1000);
    if (typeof updateCheckTimer.unref === 'function') updateCheckTimer.unref();
  }
}

ipcMain.handle('desktop:get-update-state', () => updateState);

ipcMain.handle('desktop:check-for-updates', async () => {
  if (!autoUpdater || !app.isPackaged) {
    return { ok: false, packaged: app.isPackaged, state: updateState };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true, state: updateState };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), state: updateState };
  }
});

async function runUserRequestedUpdate() {
  if (!autoUpdater || !app.isPackaged) {
    return { ok: false, packaged: app.isPackaged, state: updateState };
  }
  if (updateState.status === 'downloaded') {
    userRequestedUpdateInstall = false;
    broadcastUpdateState({
      status: 'installing',
      percent: 100,
      message: 'Cập nhật hoàn tất — đang khởi động lại...',
    });
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 250);
    return { ok: true, mode: 'quitAndInstall', state: updateState };
  }
  if (updateState.status === 'downloading') {
    userRequestedUpdateInstall = true;
    return { ok: true, mode: 'downloading', state: updateState };
  }
  userRequestedUpdateInstall = true;
  try {
    if (updateState.status !== 'available') {
      await autoUpdater.checkForUpdates();
    }
    if (updateState.status === 'up-to-date' || updateState.status === 'error') {
      userRequestedUpdateInstall = false;
      return { ok: false, reason: updateState.status, state: updateState };
    }
    broadcastUpdateState({
      status: 'downloading',
      percent: 0,
      message: 'Đang tải bản cập nhật mới...',
    });
    await autoUpdater.downloadUpdate();
    return { ok: true, mode: 'downloaded', state: updateState };
  } catch (err) {
    userRequestedUpdateInstall = false;
    broadcastUpdateState({
      status: 'error',
      message: String(err?.message || err || 'Không tải được bản cập nhật.'),
    });
    return { ok: false, error: err?.message || String(err), state: updateState };
  }
}

ipcMain.handle('desktop:start-update', () => runUserRequestedUpdate());
ipcMain.handle('desktop:install-update', () => runUserRequestedUpdate());

ipcMain.handle('desktop:reload-app', async () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { await mainWindow.webContents.session.clearCache(); } catch { /* ignore */ }
    mainWindow.webContents.reloadIgnoringCache();
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('desktop:restart-app', async () => {
  if (autoUpdater && updateState.status === 'downloaded') {
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { ok: true, mode: 'quitAndInstall' };
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      await mainWindow.webContents.session.clearCache();
      await mainWindow.webContents.session.clearStorageData({ storages: ['cachestorage', 'serviceworkers'] });
    } catch { /* ignore */ }
    await mainWindow.loadURL(APP_URL);
    return { ok: true, mode: 'reloadFresh' };
  }
  app.relaunch();
  app.exit(0);
  return { ok: true, mode: 'relaunch' };
});

const captureFrameAckWaiters = new Map();
let captureSerialQueue = Promise.resolve();

ipcMain.on('desktop:capture-web-ack', (_ev, { sessionId, frameIndex } = {}) => {
  if (!sessionId || frameIndex == null) return;
  const key = `${sessionId}:${frameIndex}`;
  const resolveAck = captureFrameAckWaiters.get(key);
  if (resolveAck) {
    captureFrameAckWaiters.delete(key);
    resolveAck();
  }
});

ipcMain.handle('desktop:capture-web-start', async (ev, opts = {}) => {
  const sender = ev.sender;
  if (!sender || sender.isDestroyed() || (mainWindow && !mainWindow.isDestroyed() && sender !== mainWindow.webContents)) {
    throw new Error('Unauthorized web capture sender');
  }
  const sid = String(opts.sessionId || `cap-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);

  const runCapture = async () => {
    try {
      const result = await captureWebTargetOffscreen({
        url: opts.url,
        origin: opts.origin || 'search',
        viewport: opts.viewport,
        capturePlan: opts.capturePlan,
        fps: opts.fps || 30,
        duration: opts.duration || 6,
        sessionId: sid,
        onFrame: async ({ sessionId, frameIndex, totalFrames, bgra, width, height }) => {
          if (sender.isDestroyed()) {
            throw new Error('Desktop renderer closed during capture');
          }
          const key = `${sessionId}:${frameIndex}`;
          const ackPromise = new Promise((resolve) => {
            const timer = setTimeout(() => {
              captureFrameAckWaiters.delete(key);
              resolve();
            }, 8000);
            captureFrameAckWaiters.set(key, () => {
              clearTimeout(timer);
              resolve();
            });
          });
          sender.send('desktop:capture-web-frame', {
            sessionId,
            frameIndex,
            totalFrames,
            bgra,
            width,
            height,
          });
          await ackPromise;
        },
      });
      return {
        ...result,
        sessionId: sid,
        screenshotPng: result.screenshotPng ? new Uint8Array(result.screenshotPng) : null,
      };
    } finally {
      for (const [key, resolveAck] of [...captureFrameAckWaiters.entries()]) {
        if (key.startsWith(`${sid}:`)) {
          captureFrameAckWaiters.delete(key);
          try { resolveAck(); } catch {}
        }
      }
    }
  };

  const chained = captureSerialQueue.then(runCapture, runCapture);
  captureSerialQueue = chained.catch(() => {});
  return chained;
});

function registerDesktopProtocol() {
  try {
    if (process.defaultApp) {
      app.setAsDefaultProtocolClient('delyai', process.execPath, [path.resolve(__dirname, 'main.cjs')]);
    } else {
      app.setAsDefaultProtocolClient('delyai');
    }
  } catch { /* ignore */ }
}

function handleProtocolArgv(argv = []) {
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.toLowerCase().startsWith('delyai://')) {
      handleProtocolUrl(arg);
      return true;
    }
  }
  return false;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!handleProtocolArgv(argv)) focusMainWindow();
  });

  app.on('open-url', (event, rawUrl) => {
    event.preventDefault();
    handleProtocolUrl(rawUrl);
  });

  app.whenReady().then(async () => {
    registerDesktopProtocol();
    startAuthBridgeServer();
    handleProtocolArgv(process.argv);
    await ensureBackendRunning();
    createWindow();
    setupAutoUpdater();
  });
}

app.on('window-all-closed', () => {
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  if (authBridgeServer) {
    try { authBridgeServer.close(); } catch { /* ignore */ }
    authBridgeServer = null;
  }
  if (serverProc) {
    try { serverProc.kill(); } catch { /* ignore */ }
  }
  if (process.platform !== 'darwin') app.quit();
});
