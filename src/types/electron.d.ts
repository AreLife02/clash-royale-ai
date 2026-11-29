export {};

declare global {
  interface Window {
    crReplay?: {
      selectAndExtractFrames: () => Promise<{
        cancelled: boolean;
        sessionId?: string;
        videoId?: string;
        frameCount?: number;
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
