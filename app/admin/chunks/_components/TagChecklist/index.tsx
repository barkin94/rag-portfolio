'use client';

import React, { useMemo, useState } from 'react';
import type { Tag } from '@/backend/shared/types';

interface TagChecklistProps {
  tags: Tag[];
  selectedIds: string[];
  onToggle: (tagId: string) => void;
  appliedIds?: Set<string>;
  suggestedIds?: Set<string>;
  scores?: Record<string, number>;
  emptyMessage?: string;
}

export default function TagChecklist({
  tags,
  selectedIds,
  onToggle,
  appliedIds,
  suggestedIds,
  scores,
  emptyMessage = 'No tags match your search.',
}: TagChecklistProps) {
  const [query, setQuery] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedTags = useMemo(
    () =>
      tags.filter(
        (tag) => selectedSet.has(tag._id) || (appliedIds?.has(tag._id) ?? false)
      ),
    [tags, selectedSet, appliedIds]
  );
  const filteredTags = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return tags;
    return tags.filter((tag) =>
      [tag.name, tag.slug, tag.description].some((value) =>
        value.toLowerCase().includes(search)
      )
    );
  }, [tags, query]);

  return (
    <div>
      {selectedTags.length > 0 && (
        <div className="mb-3">
          <p className="text-xs font-medium text-foreground/60 mb-1.5">Selected tags</p>
          <div className="flex flex-wrap gap-1.5">
            {selectedTags.map((tag) => (
              <span
                key={tag._id}
                className="px-2 py-0.5 text-xs bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 rounded"
              >
                {tag.name}
              </span>
            ))}
          </div>
        </div>
      )}
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search tags by name, slug, or description…"
        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
        {filteredTags.length === 0 ? (
          <p className="p-3 text-sm text-foreground/60">{emptyMessage}</p>
        ) : (
          filteredTags.map((tag) => {
            const applied = appliedIds?.has(tag._id) ?? false;
            const checked = applied || selectedSet.has(tag._id);
            const suggested = suggestedIds?.has(tag._id) ?? false;
            const score = scores?.[tag._id];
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
                  onChange={() => onToggle(tag._id)}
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
                    {score !== undefined && (
                      <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        score {score.toFixed(4)}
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
  );
}
