import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { hashVideoFile } from './video-identity';
import { DEFAULT_FRAME_INTERVAL_SECONDS, MAX_EXTRACTED_FRAMES, VFR_OUTPUT_SYNC_ARGS, alignFrameTimestamps, describeExtractionFailure, extractionTimeoutMs, parseSelectedFrameTimestamps, resolveFrameIntervalSeconds } from './frame-sampling';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const SESSION_ID = /^\d+$/;
const FRAME_NAME = /^frame-\d{6}\.jpg$/;

/** Failed or unverifiable extractions must not leave partial frame sets behind. */
async function discardOutput(directory: string): Promise<void> {
  try { await rm(directory, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
}

async function selectAndExtractFrames(requestedInterval: unknown = DEFAULT_FRAME_INTERVAL_SECONDS) {
  const intervalSeconds = resolveFrameIntervalSeconds(requestedInterval);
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
    '-hide_banner', '-nostats', '-loglevel', 'info', '-i', selection.filePaths[0],
    '-vf', `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${intervalSeconds})',showinfo`,
    ...VFR_OUTPUT_SYNC_ARGS,
    '-frames:v', String(MAX_EXTRACTED_FRAMES), '-q:v', '4', outputPattern
  ];

  let durationSeconds = Number.NaN;
  try {
    const probe = await execFileAsync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', selection.filePaths[0]
    ], { timeout: 30_000, maxBuffer: 1024 * 1024 });
    durationSeconds = Number(probe.stdout.trim());
  } catch {
    // FFprobe is optional; use a conservative fallback timeout when duration is unavailable.
  }

  try {
    const extraction = await execFileAsync('ffmpeg', args, {
      timeout: extractionTimeoutMs(durationSeconds),
      maxBuffer: 16 * 1024 * 1024
    });
    const files = await readdir(outputDirectory);
    const frameFiles = files.filter(file => FRAME_NAME.test(file)).sort();
    const frameCount = frameFiles.length;
    if (!frameCount) {
      await discardOutput(outputDirectory);
      return { cancelled: false, error: 'Videodan kare çıkarılamadı.' };
    }
    const parsedTimestamps = parseSelectedFrameTimestamps(extraction.stderr);
    const timestamps = alignFrameTimestamps(frameCount, parsedTimestamps);
    if (!timestamps) {
      await discardOutput(outputDirectory);
      return { cancelled: false, error: `Kare zamanları doğrulanamadı (dosya: ${frameCount}, zaman damgası: ${parsedTimestamps.length}). Video yeniden işlenmeli.` };
    }
    const frames = frameFiles.map((fileName, index) => ({ fileName, timestampMs: timestamps[index] }));
    const manifestPath = path.join(outputDirectory, 'manifest.json');
    const manifest = {
      schemaVersion: 2,
      videoId,
      sourceFileName: path.basename(selection.filePaths[0]),
      intervalSeconds,
      frames
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    return { cancelled: false, sessionId, videoId, frameCount, intervalSeconds, frameLimitReached: frameCount >= MAX_EXTRACTED_FRAMES, frames, outputDirectory, manifestPath };
  } catch (error) {
    await discardOutput(outputDirectory);
    return { cancelled: false, error: describeExtractionFailure(error).message };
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
  ipcMain.handle('replay:select-and-extract', (_event, intervalSeconds: unknown) => selectAndExtractFrames(intervalSeconds));
  ipcMain.handle('replay:read-frame', (_event, sessionId: string, fileName: string) => readExtractedFrame(sessionId, fileName));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
