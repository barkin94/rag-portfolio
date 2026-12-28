'use client';

import React, { useCallback, useState } from 'react';
import type { Tag } from '@/backend/shared/types';
import TagExtractionReview, {
  type ClosestExistingTag,
  type ExistingMatch,
  type NewCandidate,
  type TagSelection,
  type TagSuggestionReviewResult,
} from '../TagExtractionReview';

type SuggestResponse = {
  existingMatches: ExistingMatch[];
  newCandidates: NewCandidate[];
  similarTags?: ClosestExistingTag[];
  similarTagsHasMore?: boolean;
};

interface TagSuggestModalProps {
  text: string;
  currentTagIds: string[];
  tags: Tag[];
  onClose: () => void;
  onApplied: (tagIds: string[]) => Promise<void> | void;
}

export default function TagSuggestModal({
  text,
  currentTagIds,
  tags,
  onClose,
  onApplied,
}: TagSuggestModalProps) {
  const [initialTagIds] = useState(currentTagIds);
  const load = useCallback(
    async (signal: AbortSignal): Promise<TagSuggestionReviewResult> => {
      const res = await fetch('/api/admin/tags/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal,
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to suggest tags');

      const result = data as SuggestResponse;
      const currentIds = new Set(initialTagIds);
      return {
        appliedTagIds: initialTagIds,
        existingMatches: (result.existingMatches ?? []).map((match) => ({
          ...match,
          alreadyApplied: currentIds.has(match.tagId),
        })),
        newCandidates: result.newCandidates ?? [],
        similarTags: result.similarTags ?? [],
        similarTagsHasMore: Boolean(result.similarTagsHasMore),
      };
    },
    [text, initialTagIds]
  );

  const handleApply = useCallback(
    async (selection: TagSelection) => {
      const res = await fetch('/api/admin/tags/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(selection),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to apply tags');

      const addedTagIds = Array.isArray(data.addedTagIds) ? data.addedTagIds : [];
      await onApplied(addedTagIds);
    },
    [onApplied]
  );

  return (
    <TagExtractionReview
      pageContent={text}
      tags={tags}
      title="Suggest Tags"
      description="Review suggested tags and add them to this chunk."
      appliedTagsLabel="Selected tags"
      load={load}
      onApply={handleApply}
      onClose={onClose}
    />
  );
}
