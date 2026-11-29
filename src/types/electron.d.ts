export {};

declare global {
  interface Window {
    crReplay?: {
      selectAndExtractFrames: (intervalSeconds: number) => Promise<{
        cancelled: boolean;
        sessionId?: string;
        videoId?: string;
        frameCount?: number;
        intervalSeconds?: 2 | 5 | 10;
        frameLimitReached?: boolean;
        frames?: Array<{ fileName: string; timestampMs: number }>;
        outputDirectory?: string;
        manifestPath?: string;
        error?: string;
      }>;
      getFrame: (sessionId: string, fileName: string) => Promise<{
        dataUrl?: string;
        error?: string;
      }>;
    };
  }
}
