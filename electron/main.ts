import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const MAX_FRAMES = 180;
const FRAME_INTERVAL_SECONDS = 10;

async function selectAndExtractFrames() {
  const selection = await dialog.showOpenDialog({
    title: 'Clash Royale maç videosu seç',
    properties: ['openFile'],
    filters: [{ name: 'Video dosyaları', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }]
  });
  if (selection.canceled || !selection.filePaths[0]) return { cancelled: true };

  const outputDirectory = path.join(app.getPath('userData'), 'replay-frames', String(Date.now()));
  await mkdir(outputDirectory, { recursive: true });
  const outputPattern = path.join(outputDirectory, 'frame-%06d.jpg');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-i', selection.filePaths[0],
    '-vf', `fps=1/${FRAME_INTERVAL_SECONDS}`,
    '-frames:v', String(MAX_FRAMES), '-q:v', '4', outputPattern
  ];

  try {
    await execFileAsync('ffmpeg', args, { timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const files = await readdir(outputDirectory);
    const frameCount = files.filter(file => /^frame-\\d{6}\\.jpg$/.test(file)).length;
    if (!frameCount) return { cancelled: false, error: 'Videodan kare çıkarılamadı.' };
    const manifestPath = path.join(outputDirectory, 'manifest.json');
    const manifest = {
      schemaVersion: 1,
      sourceFileName: path.basename(selection.filePaths[0]),
      intervalSeconds: FRAME_INTERVAL_SECONDS,
      frames: Array.from({ length: frameCount }, (_, index) => ({
        fileName: `frame-${String(index + 1).padStart(6, '0')}.jpg`,
        timestampMs: index * FRAME_INTERVAL_SECONDS * 1000
      }))
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    return { cancelled: false, frameCount, outputDirectory, manifestPath };
  } catch (error) {
    const message = String(error);
    if (message.includes('ENOENT') || message.toLowerCase().includes('not found')) {
      return { cancelled: false, error: 'FFmpeg bulunamadı. Kare çıkarımı için FFmpeg kurup PATH içine eklemelisin.' };
    }
    return { cancelled: false, error: `Video işlenemedi: ${message.slice(0, 240)}` };
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#10131a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && (parsed.hostname === 'www.youtube.com' || parsed.hostname === 'youtube.com' || parsed.hostname === 'youtu.be')) {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed external URLs.
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = process.env.VITE_DEV_SERVER_URL;
    if (!allowed || !url.startsWith(allowed)) event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  ipcMain.handle('replay:select-and-extract', selectAndExtractFrames);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
