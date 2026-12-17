'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const { createStore } = require('./src/main/store');

app.setPath('userData', path.join(app.getPath('appData'), 'prompt-manager'));

const store = createStore(path.join(app.getPath('userData'), 'prompts.json'));

function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return { ok: true, data: await fn(...args) };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    });
  };

  handle('prompts:list', () => store.list());
  handle('prompts:create', (payload) => store.create(payload));
  handle('prompts:update', (payload) => store.update(payload));
  handle('prompts:remove', (id) => store.remove(id));
  handle('prompts:copy', async (id) => {
    const prompt = store.get(id);
    if (!prompt) throw new Error('提示词不存在');
    await clipboard.writeText(prompt.content);
    return store.incrementUsage(id);
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 720,
    minWidth: 860,
    minHeight: 560,
    title: '提示词管理器',
    backgroundColor: '#f5f5f7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  registerIpc();
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  if (process.platform === 'darwin' && app.dock && fs.existsSync(iconPath)) {
    app.dock.setIcon(iconPath);
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
