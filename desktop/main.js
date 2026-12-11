/*
 * IPTV Oynatıcı — Windows masaüstü uygulaması (Electron). MIT Lisansı.
 * Uygulamanın içinde yerel sunucuyu (server.js) çalıştırır ve kendini GitHub Releases üzerinden günceller.
 */
'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Menu, Notification } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');
const { createServer } = require('../server');

// Sabit port: tarayıcı verileri (listeler, favoriler, indirilenler) adrese bağlı olduğu için değişmemeli.
const PORT = 47813;
const ROOT = path.join(__dirname, '..');
let win = null;
let updateState = { status: 'idle' };

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(start);
}

// Bazı IPTV sunucuları "Electron" içeren kimlikleri reddeder; standart Chrome kimliği kullan.
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|iptv-oynatici|IPTV Oynatıcı)\/\S+/g, '');
app.setAppUserModelId('com.marcopasa.iptvoynatici'); // Windows bildirimleri için

function start() {
  const server = createServer(ROOT);
  server.on('error', (e) => {
    dialog.showErrorBox('MimiTV başlatılamadı',
      e.code === 'EADDRINUSE'
        ? `Gerekli bağlantı noktası (${PORT}) başka bir program tarafından kullanılıyor. O programı kapatıp tekrar deneyin.`
        : e.message);
    app.quit();
  });
  server.listen(PORT, '127.0.0.1', createWindow);
  setupUpdater();
}

let ytWin = null;
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const YT_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
const GOOGLE_HOST = /(^|\.)(google\.com|google\.com\.tr|gstatic\.com|googleusercontent\.com|ggpht\.com|ytimg\.com|googlevideo\.com)$/i;

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 380, minHeight: 500,
    backgroundColor: '#0f1115', title: 'MimiTV', show: false,
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL(`http://127.0.0.1:${PORT}/`);

  // Dış bağlantılar varsayılan tarayıcıda açılsın; uygulama başka bir siteye gitmesin.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // YouTube düğmesi: MimiTV'nin kendi penceresinde (çerezler kalıcı, giriş bir kez yapılır)
    if (frameName === 'mimi-youtube' && YT_HOST.test(hostOf(url))) {
      if (ytWin && !ytWin.isDestroyed()) { ytWin.show(); ytWin.focus(); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: {
        width: 1280, height: 800, minWidth: 400, minHeight: 300, title: 'YouTube · MimiTV', backgroundColor: '#0f0f0f',
        icon: path.join(ROOT, 'build', 'icon.png'), autoHideMenuBar: true,
        webPreferences: { partition: 'persist:youtube', contextIsolation: true, nodeIntegration: false, sandbox: true } } };
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child) => {
    ytWin = child;
    child.once('ready-to-show', () => child.maximize());
    const wc = child.webContents;
    // YouTube ve Google girişi pencerede kalır; başka siteler varsayılan tarayıcıda açılır
    const keep = (u) => /^https:\/\//i.test(u) && (YT_HOST.test(hostOf(u)) || GOOGLE_HOST.test(hostOf(u)));
    wc.setWindowOpenHandler(({ url }) => { if (keep(url)) wc.loadURL(url); else if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (e, u) => { if (!keep(u)) { e.preventDefault(); if (/^https?:\/\//i.test(u)) shell.openExternal(u); } });
    wc.session.setPermissionRequestHandler((_wc, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(perm)));
    wc.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.key === 'F11') { child.setFullScreen(!child.isFullScreen()); e.preventDefault(); }
      if (input.type === 'keyDown' && (input.key === 'BrowserBack' || (input.alt && input.key === 'ArrowLeft'))) { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    });
    child.on('closed', () => { if (ytWin === child) ytWin = null; });
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${PORT}/`)) { e.preventDefault(); shell.openExternal(url); }
  });
  // Yalnızca bildirim, tam ekran ve medya izinleri verilir.
  win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) =>
    cb(['notifications', 'fullscreen', 'media', 'clipboard-sanitized-write'].includes(perm)));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.type === 'keyDown' && input.key === 'F12' && input.control && input.shift) win.webContents.toggleDevTools();
  });
  win.on('closed', () => { win = null; });
}

/* ---------- Otomatik güncelleme ---------- */
function send(state) {
  updateState = state;
  if (win) win.webContents.send('update-state', state);
}

/** Windows bildirimi: program küçültülmüş veya arkada olsa da görünür. */
function notify(title, body, onClick) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: path.join(ROOT, 'build', 'icon.png') });
    n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } if (onClick) onClick(); });
    n.show();
  } catch {}
}
const notesText = (n) => (Array.isArray(n) ? n.map((x) => x.note || '').join('\n') : String(n || ''))
  .replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
let notified = '';

function setupUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => send({ status: 'checking' }));
  autoUpdater.on('update-available', (i) => {
    send({ status: 'downloading', version: i.version, percent: 0, notes: notesText(i.releaseNotes) });
    notify('MimiTV güncellemesi', `Yeni sürüm ${i.version} bulundu, indiriliyor…`);
  });
  autoUpdater.on('update-not-available', () => send({ status: 'latest' }));
  autoUpdater.on('download-progress', (p) => send({ ...updateState, status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => {
    send({ status: 'ready', version: i.version, notes: notesText(i.releaseNotes) });
    if (notified !== i.version) {
      notified = i.version;
      notify(`Sürüm ${i.version} yüklenmeye hazır`, 'Şimdi yüklemek için tıklayın. Program kapanınca da kendiliğinden yüklenir.',
        () => { send({ ...updateState, status: 'installing' }); setTimeout(() => autoUpdater.quitAndInstall(true, true), 800); });
    }
  });
  autoUpdater.on('error', (e) => send({ status: 'error', message: String(e && e.message || e).slice(0, 200) }));

  if (app.isPackaged) {
    setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 5000);
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 3600e3); // saatte bir
  }
}

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('update-state', () => updateState);
ipcMain.handle('update-check', async () => {
  if (!app.isPackaged) { send({ status: 'dev' }); return; }
  try { await autoUpdater.checkForUpdates(); } catch (e) { send({ status: 'error', message: e.message }); }
});
// Sessiz kurulum: sihirbaz penceresi gösterilmez, kurulum bitince program kendiliğinden yeniden açılır.
ipcMain.handle('update-install', () => {
  send({ ...updateState, status: 'installing' });
  setTimeout(() => autoUpdater.quitAndInstall(true, true), 800);
});

app.on('window-all-closed', () => app.quit());
