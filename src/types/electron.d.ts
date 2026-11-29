export {};

declare global {
  interface Window {
    crReplay?: {
      selectAndExtractFrames: () => Promise<{
        cancelled: boolean;
        frameCount?: number;
        outputDirectory?: string;
        error?: string;
      }>;
    };
  }
}
