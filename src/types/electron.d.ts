export {};

declare global {
  interface Window {
    crReplay?: {
      selectAndExtractFrames: () => Promise<{
        cancelled: boolean;
        frameCount?: number;
        outputDirectory?: string;
        manifestPath?: string;
        error?: string;
      }>;
    };
  }
}
