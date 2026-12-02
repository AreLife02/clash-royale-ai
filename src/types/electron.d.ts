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
        reused?: boolean;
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
    crDataset?: {
      hashFrame: (sessionId: string, fileName: string) => Promise<{
        sha256?: string;
        bytes?: number;
        error?: string;
      }>;
      savePackage: (suggestedName: string, base64: string) => Promise<{
        cancelled?: boolean;
        saved?: boolean;
        path?: string;
        bytes?: number;
        error?: string;
      }>;
      openPackage: () => Promise<{
        cancelled?: boolean;
        fileName?: string;
        base64?: string;
        error?: string;
      }>;
      readStore: () => Promise<{ base64?: string | null; error?: string }>;
      writeStore: (base64: string) => Promise<{ saved?: boolean; error?: string }>;
      readSamples: () => Promise<{ json?: string | null; error?: string }>;
      writeSamples: (json: string) => Promise<{ saved?: boolean; error?: string }>;
    };
    crDiscovery?: {
      youtubeSearch: (apiKey: string, query: unknown, publishedAfter: string) => Promise<{
        sources?: import('../learning/discovery').DiscoveredReplaySource[];
        fetchedAt?: string;
        error?: string;
      }>;
    };
    crTraining?: {
      start: () => Promise<{
        status: string;
        runId?: string;
        outputDir?: string;
        reportPath?: string;
        result?: { status?: string; reason?: string };
        error?: string;
      }>;
    };
  }
}
