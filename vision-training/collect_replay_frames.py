#!/usr/bin/env python3
"""Extract deduplicated replay frames and a match-aware COCO annotation template.

YouTube downloads are performed only for URLs supplied by the user. Use this tool
only for videos you own or are authorized to download and process.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse, parse_qs

import cv2

CATEGORIES = [
    {"id": 1, "name": "card", "supercategory": "clash-royale"},
    {"id": 2, "name": "unit", "supercategory": "clash-royale"},
    {"id": 3, "name": "tower", "supercategory": "clash-royale"},
    {"id": 4, "name": "elixir", "supercategory": "clash-royale"},
]


def youtube_id(source: str) -> str | None:
    try:
        url = urlparse(source)
    except ValueError:
        return None
    host = (url.hostname or "").lower()
    if host in {"youtu.be", "www.youtu.be"}:
        candidate = url.path.strip("/").split("/")[0]
    elif host in {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"}:
        candidate = parse_qs(url.query).get("v", [""])[0]
        if not candidate:
            match = re.match(r"^/(?:embed|shorts|live)/([^/?]+)", url.path)
            candidate = match.group(1) if match else ""
    else:
        return None
    return candidate if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate) else None


def stable_local_id(path: Path) -> str:
    digest = hashlib.sha256(str(path.resolve()).encode("utf-8")).hexdigest()[:12]
    return f"local_{digest}"


def download_youtube(url: str, folder: Path) -> Path:
    try:
        from yt_dlp import YoutubeDL
    except ImportError as error:
        raise RuntimeError("YouTube indirme desteği için requirements.txt paketlerini kur.") from error
    options = {
        "format": "best[ext=mp4]/best",
        "outtmpl": str(folder / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "restrictfilenames": True,
    }
    with YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        downloaded = Path(ydl.prepare_filename(info))
        if downloaded.is_file():
            return downloaded
        candidates = sorted(folder.glob(f"{info.get('id', '*')}.*"))
        if candidates:
            return candidates[0]
    raise RuntimeError(f"Video indirildi ancak dosya bulunamadı: {url}")


def difference_hash(frame) -> int:
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    bits = small[:, 1:] > small[:, :-1]
    value = 0
    for bit in bits.flatten():
        value = (value << 1) | int(bit)
    return value


def hamming(left: int, right: int) -> int:
    return (left ^ right).bit_count()


def extract_one(source: str, output: Path, interval: float, max_frames: int,
                dedupe_distance: int, min_dedupe_seconds: float) -> tuple[list[dict], dict]:
    import tempfile

    parsed_id = youtube_id(source)
    if parsed_id:
        with tempfile.TemporaryDirectory(prefix="cr-replay-") as temp:
            video_path = download_youtube(source, Path(temp))
            return extract_file(video_path, output, parsed_id, source, interval,
                                 max_frames, dedupe_distance, min_dedupe_seconds)
    video_path = Path(source).expanduser().resolve()
    if not video_path.is_file():
        raise FileNotFoundError(f"Video dosyası bulunamadı veya desteklenmeyen YouTube URL'si: {source}")
    return extract_file(video_path, output, stable_local_id(video_path), source, interval,
                        max_frames, dedupe_distance, min_dedupe_seconds)


def extract_file(video_path: Path, output: Path, video_id: str, source: str,
                 interval: float, max_frames: int, dedupe_distance: int,
                 min_dedupe_seconds: float) -> tuple[list[dict], dict]:
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise RuntimeError(f"Video açılamadı: {video_path}")
    fps = capture.get(cv2.CAP_PROP_FPS)
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    if not fps or fps <= 0:
        capture.release()
        raise RuntimeError(f"Video FPS bilgisi geçersiz: {video_path}")
    duration = frame_count / fps if frame_count > 0 else 0
    step = max(1, round(fps * interval))
    target_dir = output / "frames" / video_id
    target_dir.mkdir(parents=True, exist_ok=True)
    images: list[dict] = []
    saved_frames: list[tuple[Path, float]] = []
    last_hash = None
    last_kept_at = -min_dedupe_seconds
    read_index = 0
    sampled = 0
    duplicates = 0
    while len(images) < max_frames:
        capture.set(cv2.CAP_PROP_POS_FRAMES, read_index)
        ok, frame = capture.read()
        if not ok:
            break
        timestamp = read_index / fps
        sampled += 1
        current_hash = difference_hash(frame)
        too_close = (last_hash is not None
                     and timestamp - last_kept_at >= min_dedupe_seconds
                     and hamming(current_hash, last_hash) <= dedupe_distance)
        if too_close:
            duplicates += 1
        else:
            filename = f"{video_id}_frame_{read_index:09d}_{timestamp:08.2f}s.jpg"
            destination = target_dir / filename
            if not cv2.imwrite(str(destination), frame, [cv2.IMWRITE_JPEG_QUALITY, 94]):
                raise RuntimeError(f"Kare yazılamadı: {destination}")
            height, width = frame.shape[:2]
            saved_frames.append((destination, timestamp))
            images.append({
                "id": 0,
                "file_name": f"{video_id}/{filename}",
                "width": int(width),
                "height": int(height),
                "video_id": video_id,
                "video_url": source,
                "timestamp_seconds": round(timestamp, 3),
            })
            last_hash = current_hash
            last_kept_at = timestamp
        read_index += step
    capture.release()
    contact_sheet_dir = output / "contact-sheets" / video_id
    contact_sheet_dir.mkdir(parents=True, exist_ok=True)
    columns, rows_per_sheet, cell_width, cell_height = 5, 4, 240, 160
    per_sheet = columns * rows_per_sheet
    contact_sheets: list[str] = []
    for page_start in range(0, len(saved_frames), per_sheet):
        page_frames = saved_frames[page_start:page_start + per_sheet]
        sheet = __import__("numpy").full(
            (rows_per_sheet * cell_height, columns * cell_width, 3), 24, dtype="uint8"
        )
        for page_index, (frame_path, timestamp) in enumerate(page_frames):
            thumbnail = cv2.imread(str(frame_path))
            if thumbnail is None:
                continue
            height, width = thumbnail.shape[:2]
            scale = min((cell_width - 12) / width, (cell_height - 30) / height)
            resized = cv2.resize(thumbnail, (max(1, int(width * scale)), max(1, int(height * scale))))
            x = (page_index % columns) * cell_width + (cell_width - resized.shape[1]) // 2
            y = (page_index // columns) * cell_height + 3
            sheet[y:y + resized.shape[0], x:x + resized.shape[1]] = resized
            cv2.putText(sheet, f"{page_start + page_index + 1}: {timestamp:.1f}s",
                        ((page_index % columns) * cell_width + 6,
                         (page_index // columns + 1) * cell_height - 6),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.45, (245, 245, 245), 1, cv2.LINE_AA)
        sheet_path = contact_sheet_dir / f"sheet_{page_start // per_sheet + 1:03d}.jpg"
        cv2.imwrite(str(sheet_path), sheet, [cv2.IMWRITE_JPEG_QUALITY, 88])
        contact_sheets.append(str(sheet_path))
    stats = {
        "video_id": video_id, "source": source, "duration_seconds": round(duration, 3),
        "fps": round(fps, 3), "sample_interval_seconds": interval,
        "sampled_frames": sampled, "kept_frames": len(images),
        "near_duplicates_skipped": duplicates, "frames_dir": str(target_dir),
        "contact_sheets": contact_sheets,
    }
    return images, stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", nargs="+", required=True,
                        help="One or more local video paths or authorized YouTube URLs")
    parser.add_argument("--output", type=Path, default=Path("replay-collection"))
    parser.add_argument("--interval", type=float, default=1.0, help="Seconds between sampled frames")
    parser.add_argument("--max-frames-per-video", type=int, default=1500)
    parser.add_argument("--dedupe-distance", type=int, default=4,
                        help="dHash Hamming distance; lower removes only near-identical frames")
    parser.add_argument("--min-dedupe-seconds", type=float, default=1.0)
    args = parser.parse_args()
    if args.interval <= 0 or args.max_frames_per_video < 1:
        parser.error("interval and max-frames-per-video must be positive")
    if not 0 <= args.dedupe_distance <= 64 or args.min_dedupe_seconds < 0:
        parser.error("dedupe-distance must be 0..64 and min-dedupe-seconds cannot be negative")

    args.output.mkdir(parents=True, exist_ok=True)
    all_images: list[dict] = []
    videos: list[dict] = []
    seen: set[str] = set()
    for source in args.source:
        video_id = youtube_id(source)
        if video_id is None and Path(source).expanduser().exists():
            video_id = stable_local_id(Path(source).expanduser())
        if video_id and video_id in seen:
            print(f"Atlandı (aynı maç/video zaten işlendi): {video_id}", file=sys.stderr)
            continue
        images, stats = extract_one(source, args.output, args.interval,
                                    args.max_frames_per_video, args.dedupe_distance,
                                    args.min_dedupe_seconds)
        if not images:
            raise RuntimeError(f"Video için kare çıkarılamadı: {source}")
        seen.add(stats["video_id"])
        videos.append(stats)
        all_images.extend(images)

    for index, image in enumerate(all_images, start=1):
        image["id"] = index
    coco = {
        "info": {"description": "Clash Royale replay frames; annotate before training", "version": "1.0"},
        "licenses": [], "images": all_images, "annotations": [], "categories": CATEGORIES,
    }
    coco_path = args.output / "annotations.json"
    coco_path.write_text(json.dumps(coco, indent=2), encoding="utf-8")
    manifest = {
        "status": "frames_extracted_annotation_required",
        "videos": videos,
        "total_frames": len(all_images),
        "annotations": 0,
        "next_step": "Annotate annotations.json and frames/, then run dataset_report.py and prepare_dataset.py.",
    }
    (args.output / "collection-manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
