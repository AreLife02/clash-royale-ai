import { useEffect, useRef, useState } from 'react';
import { createOnnxDetector, type DetectorClass, type OnnxSessionLike } from '../learning/onnxDetector';

type OrtRuntime = {
  env: { wasm: { wasmPaths: string; numThreads: number; proxy: boolean } };
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(model: ArrayBuffer, options?: Record<string, unknown>): Promise<OnnxSessionLike & { release?: () => Promise<void> }> };
};

declare global { interface Window { ort?: OrtRuntime } }

function parseClasses(text: string): DetectorClass[] {
  const parsed: unknown = JSON.parse(text);
  const values = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' && 'classes' in parsed ? (parsed as { classes: unknown }).classes : null);
  if (!Array.isArray(values) || values.length === 0 || values.length > 200) throw new Error('Sınıf dosyası boş veya geçersiz.');
  return values.map((value, index) => {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Sınıf ${index + 1} geçersiz.`);
    const separator = value.indexOf('_');
    const prefix = separator > 0 ? value.slice(0, separator) : '';
    const kind = prefix === 'building' ? 'unit' : prefix;
    if (!['card', 'unit', 'tower', 'elixir'].includes(kind)) throw new Error(`'${value}' sınıfı card_, unit_, tower_ veya elixir_ ile başlamalı.`);
    const label = value.slice(separator + 1).replace(/_/g, ' ');
    if (!label) throw new Error(`'${value}' sınıfının nesne adı eksik.`);
    return { name: label, kind: kind as DetectorClass['kind'] };
  });
}

export default function VisionModelLab() {
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [classesFile, setClassesFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [status, setStatus] = useState('Model ve sınıf dosyasını seç.');
  const [busy, setBusy] = useState(false);
  const [screenActive, setScreenActive] = useState(false);
  const [streamError, setStreamError] = useState('');
  const [detections, setDetections] = useState<Array<{ label: string; kind: string; confidence: number; box: { x: number; y: number; width: number; height: number } }>>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const imageRef = useRef<HTMLImageElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<ReturnType<typeof createOnnxDetector> | null>(null);
  const frameLoopRef = useRef<number | null>(null);
  const lastInferenceRef = useRef(0);
  const inferenceBusyRef = useRef(false);
  const sessionRef = useRef<{ release?: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!imageFile) { setImageUrl(''); return; }
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  useEffect(() => () => {
    if (frameLoopRef.current !== null) cancelAnimationFrame(frameLoopRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
    void sessionRef.current?.release?.();
  }, []);

  async function ensureDetector() {
    if (detectorRef.current) return detectorRef.current;
    if (!modelFile || !classesFile) throw new Error('Önce ONNX modelini ve classes.json dosyasını seç.');
    const ort = window.ort;
    if (!ort) throw new Error('ONNX Runtime yüklenemedi. İnternet bağlantısını kontrol edip uygulamayı yeniden aç.');
    const classes = parseClasses(await classesFile.text());
    const model = await modelFile.arrayBuffer();
    ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    await sessionRef.current?.release?.();
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    sessionRef.current = session;
    detectorRef.current = createOnnxDetector({
      session,
      tensor: (data, dims) => new ort.Tensor('float32', data, dims),
      classes,
      inputSize: 640,
      confidenceThreshold: 0.35
    });
    return detectorRef.current;
  }

  function stopScreenAnalysis() {
    if (frameLoopRef.current !== null) cancelAnimationFrame(frameLoopRef.current);
    frameLoopRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    setScreenActive(false);
    inferenceBusyRef.current = false;
    setStatus('Ekran analizi durduruldu.');
  }

  async function startScreenAnalysis() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStreamError('Bu ortam ekran paylaşımını desteklemiyor.'); return;
    }
    let pendingStream: MediaStream | null = null;
    let capturePromise: Promise<MediaStream> | null = null;
    try {
      // Request capture synchronously inside the click gesture before awaiting model loading.
      capturePromise = navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false });
      setBusy(true); setStreamError('');
      const detector = await ensureDetector();
      const stream = await capturePromise;
      pendingStream = stream;
      streamRef.current = stream;
      const video = screenVideoRef.current;
      if (!video) throw new Error('Ekran görüntüsü video alanı bulunamadı.');
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      track?.addEventListener('ended', stopScreenAnalysis, { once: true });
      setScreenActive(true);
      setStatus('Ekran canlı analiz ediliyor. Durdurmak için düğmeye bas.');
      const tick = async (now: number) => {
        if (!streamRef.current) return;
        if (now - lastInferenceRef.current >= 500 && !inferenceBusyRef.current && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          inferenceBusyRef.current = true;
          lastInferenceRef.current = now;
          try {
            const result = await detector.detect(video);
            setDetections(result.detections);
            setDimensions({ width: result.sourceWidth, height: result.sourceHeight });
            setStatus(`Canlı analiz · ${result.detections.length} tespit · ${result.sourceWidth}×${result.sourceHeight}`);
          } catch (error) {
            setStreamError(error instanceof Error ? error.message : 'Canlı analiz başarısız.');
          } finally { inferenceBusyRef.current = false; }
        }
        if (streamRef.current) frameLoopRef.current = requestAnimationFrame(tick);
      };
      frameLoopRef.current = requestAnimationFrame(tick);
    } catch (error) {
      pendingStream?.getTracks().forEach(track => track.stop());
      void capturePromise?.then(stream => stream.getTracks().forEach(track => track.stop())).catch(() => undefined);
      stopScreenAnalysis();
      setStreamError(error instanceof Error ? error.message : 'Ekran paylaşımı başlatılamadı.');
    } finally { setBusy(false); }
  }

  async function runDetection() {
    const image = imageRef.current;
    if (!modelFile || !classesFile || !imageFile || !image) { setStatus('Model, sınıf listesi ve görüntü seçmelisin.'); return; }
    setBusy(true); setDetections([]);
    try {
      const detector = await ensureDetector();
      const result = await detector.detect(image);
      setDetections(result.detections);
      setDimensions({ width: result.sourceWidth, height: result.sourceHeight });
      setStatus(`${result.detections.length} nesne tespit edildi. Model: ${modelFile.name}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Model çalıştırılamadı.');
    } finally { setBusy(false); }
  }

  return <section className='panel vision-model-lab'>
    <div className='section-title'><div><h2>Görüntü modeli testi</h2><p>ONNX modelini yerel maç ekran görüntüsünde dene</p></div><span className='pill'>YOLOv8 · WASM</span></div>
    <div className='vision-model-inputs'>
      <label>ONNX model (.onnx)<input type='file' accept='.onnx,application/octet-stream' onChange={event => { detectorRef.current = null; setModelFile(event.target.files?.[0] ?? null); }} /></label>
      <label>Sınıf listesi (classes.json)<input type='file' accept='.json,application/json' onChange={event => { detectorRef.current = null; setClassesFile(event.target.files?.[0] ?? null); }} /></label>
      <label>Maç görüntüsü<input type='file' accept='image/*' onChange={event => setImageFile(event.target.files?.[0] ?? null)} /></label>
    </div>
    <div className='vision-model-actions'><button className='primary-action' disabled={busy || !modelFile || !classesFile || !imageFile} onClick={() => void runDetection()}>{busy ? 'Model hazırlanıyor...' : 'Görüntüyü analiz et'}</button>{screenActive ? <button className='danger-action' onClick={stopScreenAnalysis}>Canlı analizi durdur</button> : <button className='primary-action' disabled={busy || !modelFile || !classesFile} onClick={() => void startScreenAnalysis()}>Ekranımı analiz et</button>}</div>
    <p className='replay-message' role='status'>{status}</p>{streamError && <p className='warning' role='alert'>{streamError}</p>}
    <div className='vision-model-preview screen-preview' hidden={!screenActive}><video ref={screenVideoRef} muted playsInline />{detections.map((item, index) => <div key={`screen-${item.label}-${index}`} className={`vision-model-box kind-${item.kind}`} style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.width * 100}%`, height: `${item.box.height * 100}%` }}><span>{item.label} · %{Math.round(item.confidence * 100)}</span></div>)}</div>
    {imageUrl && !screenActive && <div className='vision-model-preview'>
      <img ref={imageRef} src={imageUrl} alt='Model tarafından analiz edilecek maç görüntüsü' onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      {detections.map((item, index) => <div key={`${item.label}-${index}`} className={`vision-model-box kind-${item.kind}`} style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.width * 100}%`, height: `${item.box.height * 100}%` }}><span>{item.label} · %{Math.round(item.confidence * 100)}</span></div>)}
    </div>}
    {detections.length > 0 && <div className='vision-model-results'><strong>{dimensions.width} × {dimensions.height} · {detections.length} tespit</strong>{detections.map((item, index) => <div key={`${item.label}-${index}`}><span>{item.label}</span><small>{item.kind} · %{Math.round(item.confidence * 100)}</small></div>)}</div>}
    <small className='hint'>Model dosyası ve görüntü bilgisayarından okunur. İlk çalıştırmada ONNX Runtime WASM dosyaları jsDelivr üzerinden yüklenir. Bu ekran yalnızca tek görüntü analizi veya kullanıcının açıkça seçtiği ekranı canlı analiz yapar. Otomatik hamle gönderme yapmaz.</small>
  </section>;
}