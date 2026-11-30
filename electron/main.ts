import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { hashVideoFile } from './video-identity';
import { DEFAULT_FRAME_INTERVAL_SECONDS, MAX_EXTRACTED_FRAMES, VFR_OUTPUT_SYNC_ARGS, alignFrameTimestamps, describeExtractionFailure, extractionTimeoutMs, parseSelectedFrameTimestamps, resolveFrameIntervalSeconds } from './frame-sampling';
import { FRAME_FILE_NAME, MAX_PACKAGE_BYTES, decodeBase64Payload, looksLikeZip, resolveFramePath } from './frame-paths';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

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
    const frameFiles = files.filter(file => FRAME_FILE_NAME.test(file)).sort();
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
  const filePath = resolveFramePath(path.join(app.getPath('userData'), 'replay-frames'), sessionId, fileName);
  if (!filePath) return { error: 'Geçersiz kare isteği.' };
  try {
    const bytes = await readFile(filePath);
    return { dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}` };
  } catch {
    return { error: 'Kare dosyası okunamadı.' };
  }
}

function replayFramesRoot(): string {
  return path.join(app.getPath('userData'), 'replay-frames');
}

function datasetStorePath(): string {
  return path.join(app.getPath('userData'), 'training-dataset', 'current.zip');
}

function samplesStorePath(): string {
  return path.join(app.getPath('userData'), 'training-dataset', 'samples.json');
}

/** Hashes the real frame file in the main process; the renderer never sees a file path. */
async function hashExtractedFrame(sessionId: unknown, fileName: unknown) {
  const filePath = resolveFramePath(replayFramesRoot(), sessionId, fileName);
  if (!filePath) return { error: 'Geçersiz kare isteği.' };
  try {
    const bytes = await readFile(filePath);
    return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  } catch {
    return { error: 'Kare dosyası okunamadı.' };
  }
}

async function saveDatasetPackage(suggestedName: unknown, base64: unknown) {
  const payload = decodeBase64Payload(base64);
  if (!payload) return { error: 'Veri seti paketi geçersiz veya boyut sınırını aşıyor.' };
  if (!looksLikeZip(payload)) return { error: 'Dosya bir ZIP paketi değil.' };
  const fallback = `clash-royale-dataset-${Date.now()}.zip`;
  const name = typeof suggestedName === 'string' && /^[A-Za-z0-9._-]{1,80}\.zip$/.test(suggestedName) ? suggestedName : fallback;
  const selection = await dialog.showSaveDialog({
    title: 'Eğitim veri setini kaydet',
    defaultPath: path.join(app.getPath('downloads'), name),
    filters: [{ name: 'ZIP paketi', extensions: ['zip'] }]
  });
  if (selection.canceled || !selection.filePath) return { cancelled: true };
  try {
    await writeFile(selection.filePath, payload);
    return { saved: true, path: selection.filePath, bytes: payload.length };
  } catch {
    return { error: 'Veri seti paketi yazılamadı.' };
  }
}

async function openDatasetPackage() {
  const selection = await dialog.showOpenDialog({
    title: 'Eğitim veri seti paketi seç',
    properties: ['openFile'],
    filters: [{ name: 'ZIP paketi', extensions: ['zip'] }]
  });
  if (selection.canceled || !selection.filePaths[0]) return { cancelled: true };
  try {
    const bytes = await readFile(selection.filePaths[0]);
    if (bytes.length > MAX_PACKAGE_BYTES) return { error: 'Paket dosyası boyut sınırını aşıyor.' };
    return { fileName: path.basename(selection.filePaths[0]), base64: bytes.toString('base64') };
  } catch {
    return { error: 'Paket dosyası okunamadı.' };
  }
}

async function readDatasetStore() {
  try {
    const bytes = await readFile(datasetStorePath());
    if (bytes.length > MAX_PACKAGE_BYTES) return { error: 'Kayıtlı veri seti boyut sınırını aşıyor.' };
    return { base64: bytes.toString('base64') };
  } catch {
    return { base64: null };
  }
}

async function writeDatasetStore(base64: unknown) {
  const payload = decodeBase64Payload(base64);
  if (!payload) return { error: 'Veri seti paketi geçersiz veya boyut sınırını aşıyor.' };
  if (!looksLikeZip(payload)) return { error: 'Dosya bir ZIP paketi değil.' };
  const target = datasetStorePath();
  const temporary = `${target}.tmp`;
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(temporary, payload);
    await rename(temporary, target);
    return { saved: true };
  } catch {
    try { await rm(temporary, { force: true }); } catch { /* best-effort cleanup */ }
    return { error: 'Veri seti kaydedilemedi.' };
  }
}

async function readSamplesStore() {
  try {
    const json = await readFile(samplesStorePath(), 'utf8');
    return { json };
  } catch {
    return { json: null };
  }
}

async function writeSamplesStore(json: unknown) {
  if (typeof json !== 'string' || json.length > 64 * 1024 * 1024) {
    return { error: 'Örnek verisi geçersiz veya boyut sınırını aşıyor.' };
  }
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return { error: 'Örnek verisi bir liste değil.' };
    const target = samplesStorePath();
    const temporary = `${target}.tmp`;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(temporary, json, 'utf8');
    await rename(temporary, target);
    return { saved: true };
  } catch {
    return { error: 'Örnek verisi kaydedilemedi.' };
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
  ipcMain.handle('dataset:hash-frame', (_event, sessionId: unknown, fileName: unknown) => hashExtractedFrame(sessionId, fileName));
  ipcMain.handle('dataset:save-package', (_event, suggestedName: unknown, base64: unknown) => saveDatasetPackage(suggestedName, base64));
  ipcMain.handle('dataset:open-package', () => openDatasetPackage());
  ipcMain.handle('dataset:read-store', () => readDatasetStore());
  ipcMain.handle('dataset:write-store', (_event, base64: unknown) => writeDatasetStore(base64));
  ipcMain.handle('dataset:read-samples', () => readSamplesStore());
  ipcMain.handle('dataset:write-samples', (_event, json: unknown) => writeSamplesStore(json));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
