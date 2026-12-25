'use client';

import React from 'react';
import type { RegenerateEmbeddingsResult } from '@/common/hooks/useRegenerateEmbeddings';

interface RegenerateEmbeddingsButtonProps {
  regenerating: boolean;
  onClick: () => void;
}

export default function RegenerateEmbeddingsButton({
  regenerating,
  onClick,
}: RegenerateEmbeddingsButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={regenerating}
      className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
    >
      {regenerating ? 'Regenerating…' : 'Regenerate Embeddings'}
    </button>
  );
}

export function RegenerateEmbeddingsStatus({
  result,
}: {
  result: RegenerateEmbeddingsResult | null;
}) {
  if (!result) return null;

  return (
    <div className={`mb-4 text-sm ${result.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {result.message}
    </div>
  );
}
