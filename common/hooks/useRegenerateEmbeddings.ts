'use client';

import { useCallback, useState } from 'react';

export type RegenerateEmbeddingsResult = {
  ok: boolean;
  message: string;
};

export function useRegenerateEmbeddings(endpoint: string) {
  const [regenerating, setRegenerating] = useState(false);
  const [result, setResult] = useState<RegenerateEmbeddingsResult | null>(null);

  const regenerate = useCallback(async () => {
    setRegenerating(true);
    setResult(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate embeddings');
      setResult({
        ok: true,
        message: `Regenerated ${data.updated} embeddings${data.skipped ? `, skipped ${data.skipped}` : ''}.`,
      });
    } catch (error) {
      setResult({
        ok: false,
        message: error instanceof Error ? error.message : 'Failed to regenerate embeddings',
      });
    } finally {
      setRegenerating(false);
    }
  }, [endpoint]);

  return { regenerating, result, regenerate };
}
