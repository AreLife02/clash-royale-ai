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
      exportReviewedDataset: (request: {
        sessionId: string;
        videoId: string;
        examples: Array<{
          frameId: string;
          fileName: string;
          timestampMs: number;
          sourceId: string;
          matchId: string;
          player: 'blue' | 'red';
          videoId: string;
          cardKey: string;
          eventId: string;
          elixirBefore?: number;
        }>;
        excluded: Array<{ frameId: string; reason: string }>;
      }) => Promise<{
        cancelled?: boolean;
        outputDirectory?: string;
        exportedCount?: number;
        excludedCount?: number;
        classCounts?: Record<string, number>;
        error?: string;
      }>;
    };
  }
}
