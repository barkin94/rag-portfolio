'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Tag } from '@/backend/shared/types';

type ExistingMatch = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
  matchedBy: 'exact' | 'similarity';
  alreadyApplied: boolean;
};

type ClosestExistingTag = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
};

type NewCandidate = {
  label: string;
  description: string;
  reason: string;
  closestExistingTag: ClosestExistingTag | null;
  similarTags?: ClosestExistingTag[];
};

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
};

type EditableCandidate = {
  key: string;
  name: string;
  description: string;
  reason: string;
  similarTags: ClosestExistingTag[];
};

interface TagExtractionModalProps {
  chunkId: string;
  pageContent: string;
  tags: Tag[];
  onClose: () => void;
  onApplied: () => Promise<void> | void;
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export default function TagExtractionModal({
  chunkId,
  pageContent,
  tags,
  onClose,
  onApplied,
}: TagExtractionModalProps) {
  const [extraction, setExtraction] = useState<ExtractionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedExistingIds, setSelectedExistingIds] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [pickerQuery, setPickerQuery] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const candidateCounter = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    setLoading(true);
    setLoadError('');
    setApplyError('');
    setExtraction(null);
    setSelectedExistingIds([]);
    setCandidates([]);
    setPickerQuery('');

    const run = async () => {
      try {
        const res = await fetch(
          `/api/admin/chunks/${encodeURIComponent(chunkId)}/tags/extract`,
          {
            method: 'POST',
            credentials: 'include',
            signal: controller.signal,
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to extract tags');
        if (cancelled) return;

        const result = data as ExtractionResponse;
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
  }, [chunkId, retryKey]);

  const tagsById = useMemo(() => new Map(tags.map((tag) => [tag._id, tag])), [tags]);
  const appliedTagIds = useMemo(
    () => new Set(extraction?.chunk.metadata.tagIds ?? []),
    [extraction]
  );
  const selectedExistingSet = useMemo(
    () => new Set(selectedExistingIds),
    [selectedExistingIds]
  );
  const matchesByTagId = useMemo(
    () => new Map((extraction?.existingMatches ?? []).map((match) => [match.tagId, match])),
    [extraction]
  );

  const filteredPickerTags = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    if (!query) return tags;
    return tags.filter((tag) =>
      [tag.name, tag.slug, tag.description].some((value) =>
        value.toLowerCase().includes(query)
      )
    );
  }, [tags, pickerQuery]);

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
      const res = await fetch(
        `/api/admin/chunks/${encodeURIComponent(chunkId)}/tags/apply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            existingTagIds: pendingExistingIds,
            newTags: newTagsPayload,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setApplyError(data.error || 'Failed to apply tags');
        return;
      }
      await onApplied();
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
            Generate Tags
          </h2>
          <p className="mt-1 text-sm text-foreground/60">
            Review existing tag matches and edit any new tags before applying.
          </p>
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
                  On this chunk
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
                  Add existing tags
                </h3>
                <p className="text-sm text-foreground/60 mb-2">
                  Search all existing tags to attach any tag the extractor did not suggest.
                </p>
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search tags by name, slug, or description…"
                  className={inputClass}
                />
                <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
                  {filteredPickerTags.length === 0 ? (
                    <p className="p-3 text-sm text-foreground/60">No tags match your search.</p>
                  ) : (
                    filteredPickerTags.map((tag) => {
                      const applied = appliedTagIds.has(tag._id);
                      const checked = applied || selectedExistingSet.has(tag._id);
                      const suggested = matchesByTagId.has(tag._id);
                      return (
                        <label
                          key={tag._id}
                          className={`flex items-start gap-3 p-2.5 text-sm ${
                            applied
                              ? 'bg-slate-50 dark:bg-slate-800/60'
                              : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={applied}
                            onChange={() => toggleExistingTag(tag._id)}
                            className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 disabled:cursor-not-allowed"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{tag.name}</span>
                              <span className="text-xs font-mono text-foreground/50">
                                {tag.slug}
                              </span>
                              {suggested && (
                                <span className="px-1.5 py-0.5 text-[11px] rounded bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                                  Suggested
                                </span>
                              )}
                              {applied && (
                                <span className="px-1.5 py-0.5 text-[11px] rounded bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                                  Applied
                                </span>
                              )}
                            </div>
                            {tag.description && (
                              <p className="mt-0.5 text-xs text-foreground/60">
                                {tag.description}
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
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
