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
  const [detections, setDetections] = useState<Array<{ label: string; kind: string; confidence: number; box: { x: number; y: number; width: number; height: number } }>>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const imageRef = useRef<HTMLImageElement>(null);
  const sessionRef = useRef<{ release?: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!imageFile) { setImageUrl(''); return; }
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  useEffect(() => () => { void sessionRef.current?.release?.(); }, []);

  async function runDetection() {
    if (!modelFile || !classesFile || !imageFile || !imageRef.current) { setStatus('Model, sınıf listesi ve görüntü seçmelisin.'); return; }
    setBusy(true); setDetections([]);
    try {
      const ort = window.ort;
      if (!ort) throw new Error('ONNX Runtime yüklenemedi. İnternet bağlantısını kontrol edip uygulamayı yeniden aç.');
      const classes = parseClasses(await classesFile.text());
      const model = await modelFile.arrayBuffer();
      const image = imageRef.current;
      if (!image.complete || !image.naturalWidth) throw new Error('Görüntü henüz hazır değil.');
      ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      await sessionRef.current?.release?.();
      const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      sessionRef.current = session;
      const detector = createOnnxDetector({
        session,
        tensor: (data, dims) => new ort.Tensor('float32', data, dims),
        classes,
        inputSize: 640,
        confidenceThreshold: 0.35
      });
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
      <label>ONNX model (.onnx)<input type='file' accept='.onnx,application/octet-stream' onChange={event => setModelFile(event.target.files?.[0] ?? null)} /></label>
      <label>Sınıf listesi (classes.json)<input type='file' accept='.json,application/json' onChange={event => setClassesFile(event.target.files?.[0] ?? null)} /></label>
      <label>Maç görüntüsü<input type='file' accept='image/*' onChange={event => setImageFile(event.target.files?.[0] ?? null)} /></label>
    </div>
    <button className='primary-action' disabled={busy || !modelFile || !classesFile || !imageFile} onClick={() => void runDetection()}>{busy ? 'Model çalışıyor...' : 'Görüntüyü analiz et'}</button>
    <p className='replay-message' role='status'>{status}</p>
    {imageUrl && <div className='vision-model-preview'>
      <img ref={imageRef} src={imageUrl} alt='Model tarafından analiz edilecek maç görüntüsü' onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      {detections.map((item, index) => <div key={`${item.label}-${index}`} className={`vision-model-box kind-${item.kind}`} style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.width * 100}%`, height: `${item.box.height * 100}%` }}><span>{item.label} · %{Math.round(item.confidence * 100)}</span></div>)}
    </div>}
    {detections.length > 0 && <div className='vision-model-results'><strong>{dimensions.width} × {dimensions.height} · {detections.length} tespit</strong>{detections.map((item, index) => <div key={`${item.label}-${index}`}><span>{item.label}</span><small>{item.kind} · %{Math.round(item.confidence * 100)}</small></div>)}</div>}
    <small className='hint'>Model dosyası ve görüntü bilgisayarından okunur. İlk çalıştırmada ONNX Runtime WASM dosyaları jsDelivr üzerinden yüklenir. Bu ekran yalnızca tek görüntü analizi yapar; canlı oyun yakalama veya otomatik hamle gönderme yapmaz.</small>
  </section>;
}