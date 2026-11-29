import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const MAX_FRAMES = 180;
const FRAME_INTERVAL_SECONDS = 10;
const SESSION_ID = /^\d+$/;
const FRAME_NAME = /^frame-\d{6}\.jpg$/;

async function hashVideoFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}

async function selectAndExtractFrames() {
  const selection = await dialog.showOpenDialog({
    title: 'Clash Royale maç videosu seç',
    properties: ['openFile'],
    filters: [{ name: 'Video dosyaları', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }]
  });
  if (selection.canceled || !selection.filePaths[0]) return { cancelled: true };

  const videoId = await hashVideoFile(selection.filePaths[0]);
  const sessionId = String(Date.now());
  const outputDirectory = path.join(app.getPath('userData'), 'replay-frames', sessionId);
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
    const frameFiles = files.filter(file => FRAME_NAME.test(file)).sort();
    const frameCount = frameFiles.length;
    if (!frameCount) return { cancelled: false, error: 'Videodan kare çıkarılamadı.' };
    const manifestPath = path.join(outputDirectory, 'manifest.json');
    const manifest = {
      schemaVersion: 1,
      videoId,
      sourceFileName: path.basename(selection.filePaths[0]),
      intervalSeconds: FRAME_INTERVAL_SECONDS,
      frames: frameFiles.map((fileName, index) => ({
        fileName,
        timestampMs: index * FRAME_INTERVAL_SECONDS * 1000
      }))
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    return { cancelled: false, sessionId, videoId, frameCount, outputDirectory, manifestPath };
  } catch (error) {
    const message = String(error);
    if (message.includes('ENOENT') || message.toLowerCase().includes('not found')) {
      return { cancelled: false, error: 'FFmpeg bulunamadı. Kare çıkarımı için FFmpeg kurup PATH içine eklemelisin.' };
    }
    return { cancelled: false, error: `Video işlenemedi: ${message.slice(0, 240)}` };
  }
}

async function readExtractedFrame(sessionId: string, fileName: string) {
  if (!SESSION_ID.test(sessionId) || !FRAME_NAME.test(fileName)) {
    return { error: 'Geçersiz kare isteği.' };
  }
  const root = path.resolve(app.getPath('userData'), 'replay-frames');
  const filePath = path.resolve(root, sessionId, fileName);
  if (!filePath.startsWith(root + path.sep)) return { error: 'Kare yolu geçersiz.' };
  try {
    const bytes = await readFile(filePath);
    return { dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}` };
  } catch {
    return { error: 'Kare dosyası okunamadı.' };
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
  ipcMain.handle('replay:read-frame', (_event, sessionId: string, fileName: string) => readExtractedFrame(sessionId, fileName));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
