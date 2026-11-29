import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent, SyntheticEvent } from 'react';
import { createCocoDataset, isAnnotatedFrame } from '../learning/visionAnnotations';
import type { AnnotatedFrame, NormalizedAnnotation, VisionClass } from '../learning/visionAnnotations';
import { loadFrameAsset, saveFrameAsset } from '../learning/frameStore';

const STORAGE_KEY = 'clash-royale-ai-vision-annotations-v1';
const CLASS_LABELS: Record<VisionClass, string> = {
  card: 'Kart',
  unit: 'Birlik',
  tower: 'Kule',
  elixir: 'İksir'
};

type Point = { x: number; y: number };
type Props = { frameId: string; videoId?: string; imageUrl?: string; timestamp: string };

function readFrames(): AnnotatedFrame[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter(isAnnotatedFrame) : [];
  } catch {
    return [];
  }
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function VisionAnnotator({ frameId, videoId, imageUrl, timestamp }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [frames, setFrames] = useState<AnnotatedFrame[]>(readFrames);
  const [kind, setKind] = useState<VisionClass>('unit');
  const [label, setLabel] = useState('Knight');
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragEnd, setDragEnd] = useState<Point | null>(null);
  const [message, setMessage] = useState('');

  const currentFrame = frames.find(frame => frame.id === frameId);
  const annotations = currentFrame?.annotations ?? [];
  const preview = useMemo(() => {
    if (!dragStart || !dragEnd) return null;
    return {
      x: Math.min(dragStart.x, dragEnd.x),
      y: Math.min(dragStart.y, dragEnd.y),
      width: Math.abs(dragEnd.x - dragStart.x),
      height: Math.abs(dragEnd.y - dragStart.y)
    };
  }, [dragStart, dragEnd]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(frames));
  }, [frames]);

  useEffect(() => {
    setDragStart(null);
    setDragEnd(null);
    setMessage('');
  }, [frameId]);

  function updateCurrent(update: (frame: AnnotatedFrame) => AnnotatedFrame) {
    setFrames(current => {
      const existing = current.find(frame => frame.id === frameId);
      if (!existing) return current;
      return current.map(frame => frame.id === frameId ? update(frame) : frame);
    });
  }

  function onImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    const image = event.currentTarget;
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    setFrames(current => {
      const existing = current.find(frame => frame.id === frameId);
      if (existing) {
        return current.map(frame => frame.id === frameId ? { ...frame, ...(videoId ? { videoId } : {}), width, height } : frame);
      }
      return [...current, { id: frameId, fileName: `${frameId}.jpg`, ...(videoId ? { videoId } : {}), width, height, annotations: [] }];
    });
    if (imageUrl) void saveFrameAsset(frameId, imageUrl).catch(() => {
      setMessage('Görüntü geçici olarak kullanılabilir; kalıcı kaydedilemedi.');
    });
  }

  function normalizedPoint(event: PointerEvent<HTMLDivElement>): Point | null {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    };
  }

  function beginBox(event: React.PointerEvent<HTMLDivElement>) {
    if (!imageUrl || event.button !== 0) return;
    const point = normalizedPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart(point);
    setDragEnd(point);
  }

  function moveBox(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragStart) return;
    const point = normalizedPoint(event);
    if (point) setDragEnd(point);
  }

  function finishBox(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragStart) return;
    const point = normalizedPoint(event) ?? dragEnd;
    if (point) {
      const x = Math.min(dragStart.x, point.x);
      const y = Math.min(dragStart.y, point.y);
      const width = Math.abs(point.x - dragStart.x);
      const height = Math.abs(point.y - dragStart.y);
      if (width >= 0.008 && height >= 0.008) {
        const annotation: NormalizedAnnotation = {
          id: `box-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          label: label.trim() || CLASS_LABELS[kind],
          kind,
          x, y, width, height
        };
        updateCurrent(frame => ({ ...frame, annotations: [...frame.annotations, annotation] }));
        setMessage('Etiket eklendi.');
      } else {
        setMessage('Kutu çok küçük. Nesnenin çevresini daha geniş çiz.');
      }
    }
    setDragStart(null);
    setDragEnd(null);
  }

  async function exportCoco() {
    try {
      const candidates = frames.filter(frame => frame.annotations.length > 0);
      if (!candidates.length) {
        setMessage('Önce en az bir nesneyi kutu içine al.');
        return;
      }
      const exportable: AnnotatedFrame[] = [];
      const assets: Array<{ name: string; blob: Blob }> = [];
      for (const frame of candidates) {
        const blob = frame.id === frameId && imageUrl
          ? (await fetch(imageUrl)).blob()
          : loadFrameAsset(frame.id);
        const resolved = await blob;
        if (!resolved) continue;
        exportable.push(frame);
        assets.push({ name: frame.fileName, blob: resolved });
      }
      if (!exportable.length) throw new Error('Dışa aktarılacak kayıtlı görüntü bulunamadı.');
      const dataset = createCocoDataset(exportable);
      downloadBlob(new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' }), 'clash-royale-vision-coco.json');
      assets.forEach(asset => downloadBlob(asset.blob, asset.name));
      setMessage(`COCO etiketi ve ${assets.length} görüntü dışa aktarıldı. Tarayıcı birden fazla indirmeye izin isteyebilir.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'COCO dışa aktarma başarısız.');
    }
  }

  if (!imageUrl) {
    return <div className="vision-annotator-empty">Bu YouTube zaman işaretinde görüntü karesi yok. Etiketleme için bilgisayardan yerel maç videosu yükleyip kare yakala.</div>;
  }

  return (
    <section className="vision-annotator">
      <div className="vision-annotator-heading">
        <div><strong>Görüntü etiketleme</strong><small>{timestamp} · {annotations.length} kutu</small></div>
        <span>Fareyle nesnenin çevresini çiz</span>
      </div>
      <div
        ref={stageRef}
        className="vision-stage"
        onPointerDown={beginBox}
        onPointerMove={moveBox}
        onPointerUp={finishBox}
        onPointerCancel={finishBox}
      >
        <img src={imageUrl} alt="Etiketlenecek Clash Royale maç karesi" draggable={false} onLoad={onImageLoad} />
        {annotations.map((item, index) => (
          <div key={item.id} className={`vision-box kind-${item.kind}`} style={{
            left: `${item.x * 100}%`, top: `${item.y * 100}%`,
            width: `${item.width * 100}%`, height: `${item.height * 100}%`
          }}><span>{item.label || CLASS_LABELS[item.kind]} · {index + 1}</span></div>
        ))}
        {preview && <div className="vision-box preview" style={{
          left: `${preview.x * 100}%`, top: `${preview.y * 100}%`,
          width: `${preview.width * 100}%`, height: `${preview.height * 100}%`
        }} />}
      </div>
      <div className="vision-tools">
        <label>Nesne türü<select value={kind} onChange={event => {
          const next = event.target.value as VisionClass;
          setKind(next);
          setLabel(CLASS_LABELS[next]);
        }}>
          {Object.entries(CLASS_LABELS).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select></label>
        <label>Etiket adı<input value={label} onChange={event => setLabel(event.target.value)} placeholder="Örn. Knight, Hog Rider, Princess Tower" /></label>
      </div>
      {annotations.length > 0 && <div className="vision-annotation-list">
        {annotations.map((item, index) => <div key={item.id}>
          <span><b>{index + 1}. {item.label}</b><small>{CLASS_LABELS[item.kind]} · X {Math.round(item.x * 100)}% / Y {Math.round(item.y * 100)}%</small></span>
          <button onClick={() => updateCurrent(frame => ({ ...frame, annotations: frame.annotations.filter(box => box.id !== item.id) }))}>Sil</button>
        </div>)}
      </div>}
      <div className="vision-footer">
        <button onClick={exportCoco} disabled={!frames.some(frame => frame.annotations.length > 0)}>COCO veri setini dışa aktar</button>
        <small>Etiketler bu bilgisayarda saklanır.</small>
      </div>
      {message && <p className="replay-message">{message}</p>}
    </section>
  );
}
