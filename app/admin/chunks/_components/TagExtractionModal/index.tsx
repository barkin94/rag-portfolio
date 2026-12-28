'use client';

import React, { useCallback } from 'react';
import type { Tag } from '@/backend/shared/types';
import TagExtractionReview, {
  type ClosestExistingTag,
  type ExistingMatch,
  type NewCandidate,
  type TagSelection,
  type TagSuggestionReviewResult,
} from '../TagExtractionReview';

type ExtractionResponse = {
  chunk: {
    id: string;
    metadata: {
      tagIds: string[];
      source: string;
    };
  };
  existingMatches: ExistingMatch[];
  newCandidates: NewCandidate[];
  similarTags?: ClosestExistingTag[];
  similarTagsHasMore?: boolean;
};

interface TagExtractionModalProps {
  chunkId: string;
  pageContent: string;
  tags: Tag[];
  onClose: () => void;
  onApplied: () => Promise<void> | void;
}

export default function TagExtractionModal({
  chunkId,
  pageContent,
  tags,
  onClose,
  onApplied,
}: TagExtractionModalProps) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<TagSuggestionReviewResult> => {
      const res = await fetch(
        `/api/admin/chunks/${encodeURIComponent(chunkId)}/tags/extract`,
        {
          method: 'POST',
          credentials: 'include',
          signal,
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to extract tags');

      const result = data as ExtractionResponse;
      return {
        appliedTagIds: result.chunk.metadata.tagIds ?? [],
        existingMatches: result.existingMatches ?? [],
        newCandidates: result.newCandidates ?? [],
        similarTags: result.similarTags ?? [],
        similarTagsHasMore: Boolean(result.similarTagsHasMore),
      };
    },
    [chunkId]
  );

  const handleApply = useCallback(
    async (selection: TagSelection) => {
      const res = await fetch(
        `/api/admin/chunks/${encodeURIComponent(chunkId)}/tags/apply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(selection),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to apply tags');
      await onApplied();
    },
    [chunkId, onApplied]
  );

  return (
    <TagExtractionReview
      pageContent={pageContent}
      tags={tags}
      load={load}
      onApply={handleApply}
      onClose={onClose}
    />
  );
}
