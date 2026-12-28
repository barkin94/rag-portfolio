'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Tag } from '@/backend/shared/types';
import TagChecklist from '../TagChecklist';

export type ExistingMatch = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
  matchedBy: 'exact' | 'similarity';
  alreadyApplied: boolean;
};

export type ClosestExistingTag = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
};

export type NewCandidate = {
  label: string;
  description: string;
  reason: string;
  closestExistingTag: ClosestExistingTag | null;
  similarTags?: ClosestExistingTag[];
};

export type TagSuggestionReviewResult = {
  appliedTagIds: string[];
  existingMatches: ExistingMatch[];
  newCandidates: NewCandidate[];
  similarTags?: ClosestExistingTag[];
  similarTagsHasMore?: boolean;
};

export type TagSelection = {
  existingTagIds: string[];
  newTags: Array<{ name: string; description: string }>;
};

type EditableCandidate = {
  key: string;
  name: string;
  description: string;
  reason: string;
  similarTags: ClosestExistingTag[];
};

interface TagExtractionReviewProps {
  pageContent: string;
  tags: Tag[];
  title?: string;
  description?: string;
  appliedTagsLabel?: string;
  load: (signal: AbortSignal) => Promise<TagSuggestionReviewResult>;
  onApply: (selection: TagSelection) => Promise<void>;
  onClose: () => void;
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export default function TagExtractionReview({
  pageContent,
  tags,
  title = 'Generate Tags',
  description = 'Review existing tag matches and edit any new tags before applying.',
  appliedTagsLabel = 'On this chunk',
  load,
  onApply,
  onClose,
}: TagExtractionReviewProps) {
  const [extraction, setExtraction] = useState<TagSuggestionReviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedExistingIds, setSelectedExistingIds] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const candidateCounter = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    setLoading(true);
    setLoadError('');
    setApplyError('');
    setLoadingMore(false);
    setMoreError('');
    setExtraction(null);
    setSelectedExistingIds([]);
    setCandidates([]);

    const run = async () => {
      try {
        const result = await load(controller.signal);
        if (cancelled) return;

        setExtraction(result);
        setSelectedExistingIds(
          (result.existingMatches ?? [])
            .filter((match) => !match.alreadyApplied)
            .map((match) => match.tagId)
        );
        setCandidates(
          (result.newCandidates ?? []).map((candidate) => ({
            key: `candidate-${++candidateCounter.current}`,
            name: candidate.label,
            description: candidate.description,
            reason: candidate.reason,
            similarTags:
              candidate.similarTags ??
              (candidate.closestExistingTag ? [candidate.closestExistingTag] : []),
          }))
        );
      } catch (error) {
        if (controller.signal.aborted || cancelled) return;
        setLoadError(error instanceof Error ? error.message : 'Failed to extract tags');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [load, retryKey]);

  const tagsById = useMemo(() => new Map(tags.map((tag) => [tag._id, tag])), [tags]);
  const appliedTagIds = useMemo(
    () => new Set(extraction?.appliedTagIds ?? []),
    [extraction]
  );
  const selectedExistingSet = useMemo(
    () => new Set(selectedExistingIds),
    [selectedExistingIds]
  );
  const suggestedTagIds = useMemo(
    () => new Set((extraction?.existingMatches ?? []).map((match) => match.tagId)),
    [extraction]
  );
  const similarTags = useMemo(
    () =>
      (extraction?.similarTags ?? []).map(
        (similar): Tag =>
          tagsById.get(similar.tagId) ?? {
            _id: similar.tagId,
            name: similar.name,
            slug: similar.slug,
            description: similar.description,
            createdAt: '',
            updatedAt: '',
          }
      ),
    [extraction, tagsById]
  );
  const similarTagScores = useMemo(
    () =>
      Object.fromEntries(
        (extraction?.similarTags ?? []).map((tag) => [tag.tagId, tag.score])
      ),
    [extraction]
  );

  const toggleExistingTag = (tagId: string) => {
    if (appliedTagIds.has(tagId)) return;
    setSelectedExistingIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const updateCandidate = (
    key: string,
    field: 'name' | 'description',
    value: string
  ) => {
    setCandidates((prev) =>
      prev.map((candidate) =>
        candidate.key === key ? { ...candidate, [field]: value } : candidate
      )
    );
  };

  const removeCandidate = (key: string) => {
    setCandidates((prev) => prev.filter((candidate) => candidate.key !== key));
  };

  const addCandidate = () => {
    setCandidates((prev) => [
      ...prev,
      {
        key: `candidate-${++candidateCounter.current}`,
        name: '',
        description: '',
        reason: '',
        similarTags: [],
      },
    ]);
  };

  const handleLoadMore = async () => {
    if (loadingMore || !extraction) return;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await fetch('/api/admin/tags/similar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          text: pageContent,
          offset: extraction.similarTags?.length ?? 0,
          limit: 10,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load more tags');
      const nextTags: ClosestExistingTag[] = Array.isArray(data.tags) ? data.tags : [];
      setExtraction((prev) =>
        prev
          ? {
              ...prev,
              similarTags: [...(prev.similarTags ?? []), ...nextTags],
              similarTagsHasMore: Boolean(data.hasMore),
            }
          : prev
      );
    } catch (error) {
      setMoreError(error instanceof Error ? error.message : 'Failed to load more tags');
    } finally {
      setLoadingMore(false);
    }
  };

  const newTagsPayload = candidates.map((candidate) => ({
    name: candidate.name.trim(),
    description: candidate.description.trim(),
  }));
  const hasBlankCandidate = candidates.some((candidate) => !candidate.name.trim());
  const normalizedCandidateNames = newTagsPayload.map((tag) => normalizeName(tag.name));
  const duplicateCandidateNames =
    new Set(normalizedCandidateNames.filter(Boolean)).size !==
    normalizedCandidateNames.filter(Boolean).length;
  const hasCandidateError = hasBlankCandidate || duplicateCandidateNames;
  const pendingExistingIds = selectedExistingIds.filter((id) => !appliedTagIds.has(id));
  const hasChanges =
    pendingExistingIds.length > 0 || newTagsPayload.some((tag) => tag.name.length > 0);
  const canApply =
    Boolean(extraction) && !applying && hasChanges && !hasCandidateError;

  const handleApply = async () => {
    if (!extraction || applying) return;
    if (hasBlankCandidate) {
      setApplyError('New tag names cannot be empty.');
      return;
    }
    if (duplicateCandidateNames) {
      setApplyError('New tag names must be unique.');
      return;
    }
    if (!hasChanges) return;

    setApplying(true);
    setApplyError('');
    try {
      await onApply({
        existingTagIds: pendingExistingIds,
        newTags: newTagsPayload,
      });
      onClose();
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : 'Failed to apply tags');
    } finally {
      setApplying(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tag-extraction-modal-title"
        className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-slate-200 dark:border-slate-700">
          <h2
            id="tag-extraction-modal-title"
            className="text-xl font-bold text-foreground"
          >
            {title}
          </h2>
          <p className="mt-1 text-sm text-foreground/60">{description}</p>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-2">Chunk text</h3>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words">
              {pageContent || '(empty chunk)'}
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-foreground/60">
              Analyzing chunk and matching existing tags…
            </div>
          ) : loadError ? (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryKey((key) => key + 1)}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Retry
              </button>
            </div>
          ) : extraction ? (
            <>
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-2">
                  {appliedTagsLabel}
                </h3>
                {appliedTagIds.size === 0 ? (
                  <p className="text-sm text-foreground/60">No tags applied yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {[...appliedTagIds].map((tagId) => (
                      <span
                        key={tagId}
                        className="px-2 py-0.5 text-xs bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 rounded"
                      >
                        {tagsById.get(tagId)?.name ?? tagId}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-foreground mb-2">
                  Existing tag matches
                </h3>
                {extraction.existingMatches.length === 0 ? (
                  <p className="text-sm text-foreground/60">
                    No existing tags matched this chunk.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {extraction.existingMatches.map((match) => {
                      const applied = match.alreadyApplied || appliedTagIds.has(match.tagId);
                      const checked = applied || selectedExistingSet.has(match.tagId);
                      return (
                        <label
                          key={match.tagId}
                          className={`flex items-start gap-3 rounded-lg border p-3 ${
                            applied
                              ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
                              : 'border-slate-300 dark:border-slate-600 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={applied}
                            onChange={() => toggleExistingTag(match.tagId)}
                            className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 disabled:cursor-not-allowed"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-foreground">
                                {match.name}
                              </span>
                              <span className="text-xs font-mono text-foreground/50">
                                {match.slug}
                              </span>
                              <span className="px-1.5 py-0.5 text-[11px] rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {match.matchedBy === 'exact'
                                  ? 'Matched by exact name/slug'
                                  : 'Matched by vector similarity'}
                              </span>
                              <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                score {match.score.toFixed(4)}
                              </span>
                              {applied && (
                                <span className="px-1.5 py-0.5 text-[11px] rounded bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                                  Already applied
                                </span>
                              )}
                            </div>
                            {match.description && (
                              <p className="mt-1 text-sm text-foreground/60">
                                {match.description}
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">
                  Similar existing tags
                </h3>
                <p className="text-sm text-foreground/60 mb-2">
                  Top 10 existing tags most similar to this chunk.
                </p>
                <TagChecklist
                  tags={similarTags}
                  selectedIds={selectedExistingIds}
                  appliedIds={appliedTagIds}
                  suggestedIds={suggestedTagIds}
                  scores={similarTagScores}
                  onToggle={toggleExistingTag}
                  emptyMessage="No similar existing tags found."
                />
                {extraction.similarTagsHasMore && (
                  <div className="mt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleLoadMore}
                      disabled={loadingMore}
                      className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded-lg text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loadingMore ? 'Loading…' : 'More'}
                    </button>
                    {moreError && (
                      <span className="text-sm text-red-600 dark:text-red-400">{moreError}</span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-foreground">New tags</h3>
                  <button
                    type="button"
                    onClick={addCandidate}
                    className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded-lg text-foreground hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    + Add tag
                  </button>
                </div>
                {candidates.length === 0 ? (
                  <p className="text-sm text-foreground/60">
                    No new tags suggested. New tags are only created when you approve them.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {candidates.map((candidate, index) => (
                      <div
                        key={candidate.key}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium uppercase tracking-wide text-foreground/50">
                            New tag {index + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeCandidate(candidate.key)}
                            className="px-2 py-1 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                          >
                            Remove
                          </button>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-foreground/70 mb-1">
                            Name
                          </label>
                          <input
                            type="text"
                            value={candidate.name}
                            onChange={(e) =>
                              updateCandidate(candidate.key, 'name', e.target.value)
                            }
                            placeholder="Tag name"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-foreground/70 mb-1">
                            Description
                          </label>
                          <textarea
                            value={candidate.description}
                            onChange={(e) =>
                              updateCandidate(candidate.key, 'description', e.target.value)
                            }
                            rows={2}
                            placeholder="What kind of chunks belong under this tag?"
                            className={inputClass}
                          />
                        </div>
                        {candidate.reason && (
                          <p className="text-xs text-foreground/60">
                            Reason: {candidate.reason}
                          </p>
                        )}
                        {candidate.similarTags.length > 0 && (
                          <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 p-2.5">
                            <p className="text-xs font-medium text-foreground/60 mb-1">
                              Searched existing tags
                            </p>
                            <ul className="space-y-1">
                              {candidate.similarTags.map((tag) => (
                                <li
                                  key={tag.tagId}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="min-w-0 truncate text-foreground/80">
                                    {tag.name}{' '}
                                    <span className="font-mono text-foreground/50">
                                      {tag.slug}
                                    </span>
                                  </span>
                                  <span className="font-mono text-foreground/70">
                                    {tag.score.toFixed(4)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ))}
                    {hasCandidateError && (
                      <p className="text-sm text-red-600 dark:text-red-400">
                        {hasBlankCandidate
                          ? 'New tag names cannot be empty.'
                          : 'New tag names must be unique.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : null}

          {applyError && (
            <div className="text-sm text-red-600 dark:text-red-400">{applyError}</div>
          )}
        </div>

        <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!canApply}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {applying ? 'Applying…' : 'Apply Tags'}
          </button>
        </div>
      </div>
    </div>
  );
}
