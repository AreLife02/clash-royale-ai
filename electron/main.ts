import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { hashVideoFile } from './video-identity';
import { readSamplesStoreFile } from './sample-store';
import { DEFAULT_FRAME_INTERVAL_SECONDS, MAX_EXTRACTED_FRAMES, VFR_OUTPUT_SYNC_ARGS, alignFrameTimestamps, describeExtractionFailure, extractionTimeoutMs, parseSelectedFrameTimestamps, resolveFrameIntervalSeconds } from './frame-sampling';
import { FRAME_FILE_NAME, MAX_PACKAGE_BYTES, decodeBase64Payload, looksLikeZip, resolveFramePath } from './frame-paths';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeYouTubeItems, youtubeSearchUrl } from './youtube-discovery';

const execFileAsync = promisify(execFile);

/** Failed or unverifiable extractions must not leave partial frame sets behind. */
async function discardOutput(directory: string): Promise<void> {
  try { await rm(directory, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
}

async function findExistingExtraction(videoId: string, requestedInterval: 2 | 5 | 10): Promise<{ sessionId: string; videoId: string; frameCount: number; intervalSeconds: 2 | 5 | 10; frameLimitReached: boolean; frames: Array<{ fileName: string; timestampMs: number }>; manifestPath: string } | null> {
  const root = path.join(app.getPath('userData'), 'replay-frames');
  try {
    const directories = await readdir(root, { withFileTypes: true });
    for (const directory of directories.filter(item => item.isDirectory())) {
      const manifestPath = path.join(root, directory.name, 'manifest.json');
      try {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { videoId?: string; intervalSeconds?: 2 | 5 | 10; frames?: Array<{ fileName: string; timestampMs: number }> };
        if (manifest.videoId !== videoId || (manifest.intervalSeconds ?? 5) !== requestedInterval || !Array.isArray(manifest.frames) || !manifest.frames.length) continue;
        return { sessionId: directory.name, videoId, frameCount: manifest.frames.length, intervalSeconds: manifest.intervalSeconds ?? 5, frameLimitReached: manifest.frames.length >= MAX_EXTRACTED_FRAMES, frames: manifest.frames, manifestPath };
      } catch { /* Ignore incomplete or unrelated extraction folders. */ }
    }
  } catch { /* No extraction root yet. */ }
  return null;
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
  const existing = await findExistingExtraction(videoId, intervalSeconds);
  if (existing) return { cancelled: false, ...existing, reused: true };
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
  return readSamplesStoreFile(samplesStorePath());
}

/** Starts the fixed training command; renderer cannot provide an executable or path. */
async function startCardModelTraining() {
  const dataset = datasetStorePath();
  const runId = String(Date.now());
  const outputDir = path.join(app.getPath('userData'), 'training-runs', runId);
  try { await readFile(dataset); } catch { return { status: 'dataset-missing', error: 'Eğitim veri seti bulunamadı. Önce doğrulanmış JPEG ZIP veri setini oluşturun.' }; }
  await mkdir(outputDir, { recursive: true });
  const python = process.env.CLASH_ROYALE_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const pythonWorkingDirectory = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath();
  const pythonRoot = path.join(pythonWorkingDirectory, 'python');
  const smokeArgs = process.env.CR_TRAINING_SMOKE === '1' ? ['--epochs', '1', '--image-size', '16', '--min-records', '1', '--min-videos', '3', '--cpu'] : [];
  try {
    await execFileAsync(python, ['-m', 'clash_royale_ml.train', '--dataset', dataset, '--output-dir', outputDir, ...smokeArgs], {
      cwd: pythonWorkingDirectory,
      env: { ...process.env, PYTHONPATH: [pythonRoot, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) },
      timeout: 2 * 60 * 60 * 1000,
      maxBuffer: 32 * 1024 * 1024
    });
  } catch (error) {
    try {
      const result = JSON.parse(await readFile(path.join(outputDir, 'training-result.json'), 'utf8')) as { status?: string; reason?: string };
      return { status: result.status ?? 'process-error', runId, outputDir, result, reportPath: path.join(outputDir, 'training-report.md') };
    } catch { /* No structured result exists; return the process failure below. */ }
    return { status: 'process-error', runId, outputDir, error: `Python eğitim süreci başarısız oldu: ${String(error).slice(0, 300)}` };
  }
  try {
    const result = JSON.parse(await readFile(path.join(outputDir, 'training-result.json'), 'utf8')) as { status?: string; reason?: string };
    return { status: result.status ?? 'completed', runId, outputDir, result, reportPath: path.join(outputDir, 'training-report.md') };
  } catch {
    return { status: 'result-missing', runId, outputDir, error: 'Eğitim sonucu JSON raporu bulunamadı.' };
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

/** Searches YouTube metadata only; it never downloads or processes remote media. */
async function discoverYouTubeVideos(apiKey: unknown, query: unknown, publishedAfter: unknown) {
  if (typeof apiKey !== 'string' || apiKey.trim().length < 10 || apiKey.length > 256) return { error: 'Geçerli bir YouTube Data API anahtarı gerekli.' };
  if (!query || typeof query !== 'object') return { error: 'Kaynak keşif sorgusu geçersiz.' };
  const candidate = query as { label?: string; q?: string; kind?: 'deck-gameplay' | 'professional-match' | 'multi-archetype'; archetype?: string };
  if (typeof candidate.q !== 'string' || !candidate.q.trim() || typeof candidate.label !== 'string' || (candidate.kind !== 'deck-gameplay' && candidate.kind !== 'professional-match' && candidate.kind !== 'multi-archetype')) {
    return { error: 'Kaynak keşif sorgusu eksik veya geçersiz.' };
  }
  const after = typeof publishedAfter === 'string' && Number.isFinite(Date.parse(publishedAfter)) ? publishedAfter : new Date(Date.now() - 30 * 86400000).toISOString();
  try {
    const response = await fetch(youtubeSearchUrl(apiKey.trim(), candidate as { label: string; q: string; kind: 'deck-gameplay' | 'professional-match' | 'multi-archetype'; archetype?: string }, after), { signal: AbortSignal.timeout(20_000) });
    const payload = await response.json() as { items?: unknown[]; error?: { message?: string } };
    if (!response.ok) return { error: `YouTube keşfi başarısız: ${payload.error?.message ?? response.statusText}` };
    return { sources: normalizeYouTubeItems(Array.isArray(payload.items) ? payload.items as Array<{ id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; publishedAt?: string } }> : [], candidate as { label: string; q: string; kind: 'deck-gameplay' | 'professional-match' | 'multi-archetype'; archetype?: string }), fetchedAt: new Date().toISOString() };
  } catch (error) {
    return { error: `YouTube keşfi başarısız: ${String(error).slice(0, 180)}` };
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
  ipcMain.handle('training:start', () => startCardModelTraining());
  ipcMain.handle('discovery:youtube-search', (_event, apiKey: unknown, query: unknown, publishedAfter: unknown) => discoverYouTubeVideos(apiKey, query, publishedAfter));
  if (process.env.CR_TRAINING_SMOKE === '1') {
    void startCardModelTraining().then(result => { console.log(`[training-smoke] ${JSON.stringify(result)}`); app.quit(); });
  } else {
    createWindow();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
