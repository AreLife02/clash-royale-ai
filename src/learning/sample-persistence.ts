import type { CardVisualSample } from './vision';

export type SampleWriter = (serialized: string) => Promise<{ saved?: boolean; error?: string }>;

/** A sample becomes visible only after its durable write succeeds. */
export async function persistSampleList(
  samples: CardVisualSample[],
  write: SampleWriter
): Promise<{ saved: boolean; error?: string }> {
  try {
    const result = await write(JSON.stringify(samples));
    if (result.error || result.saved === false) return { saved: false, error: result.error ?? 'Örnekler kalıcı depolamaya yazılamadı.' };
    return { saved: true };
  } catch (error) {
    return { saved: false, error: `Örnekler kalıcı depolamaya yazılamadı: ${String(error)}` };
  }
}
