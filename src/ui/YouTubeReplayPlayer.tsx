import { useEffect, useRef } from 'react';
import { loadYouTubeIframeApi, type YouTubePlayerInstance } from './youtubeApi';

type Props = {
  videoId: string;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onError: (message: string) => void;
};

const YOUTUBE_ERRORS: Record<number, string> = {
  2: 'YouTube video kimliği geçersiz.',
  5: 'Video bu oynatıcıda açılamadı.',
  100: 'Video bulunamadı, kaldırılmış veya gizli.',
  101: 'Video sahibi uygulama içinde oynatmaya izin vermiyor.',
  150: 'Video sahibi uygulama içinde oynatmaya izin vermiyor.'
};

export default function YouTubeReplayPlayer({ videoId, onTimeUpdate, onError }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayerInstance | null>(null);
  const callbacksRef = useRef({ onTimeUpdate, onError });
  callbacksRef.current = { onTimeUpdate, onError };

  useEffect(() => {
    let cancelled = false;
    let pollId: number | undefined;
    let player: YouTubePlayerInstance | null = null;

    loadYouTubeIframeApi()
      .then(YT => {
        if (cancelled || !mountRef.current) return;

        const playerVars: Record<string, number | string> = {
          autoplay: 0,
          controls: 1,
          enablejsapi: 1,
          playsinline: 1,
          rel: 0
        };
        if (window.location.protocol !== 'file:') {
          playerVars.origin = window.location.origin;
        }

        player = new YT.Player(mountRef.current, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars,
          events: {
            onReady: event => {
              if (cancelled) {
                event.target.destroy();
                return;
              }
              playerRef.current = event.target;
              const update = () => {
                const current = playerRef.current;
                if (!current) return;
                const currentTime = current.getCurrentTime();
                const duration = current.getDuration();
                if (Number.isFinite(currentTime) && Number.isFinite(duration)) {
                  callbacksRef.current.onTimeUpdate(currentTime, duration);
                }
              };
              update();
              pollId = window.setInterval(update, 500);
            },
            onError: event => {
              callbacksRef.current.onError(
                YOUTUBE_ERRORS[event.data] ?? `YouTube oynatıcı hatası (kod ${event.data}).`
              );
            }
          }
        });
        playerRef.current = player;
      })
      .catch(error => {
        if (!cancelled) {
          callbacksRef.current.onError(error instanceof Error ? error.message : 'YouTube oynatıcısı yüklenemedi.');
        }
      });

    return () => {
      cancelled = true;
      if (pollId !== undefined) window.clearInterval(pollId);
      playerRef.current = null;
      player?.destroy();
    };
  }, [videoId]);

  return <div className="youtube-player-shell"><div ref={mountRef} className="youtube-player-mount" /></div>;
}
