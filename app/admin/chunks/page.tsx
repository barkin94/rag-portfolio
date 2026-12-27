'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Tag } from '@/backend/shared/types';
import RegenerateEmbeddingsButton, { RegenerateEmbeddingsStatus } from '@/common/components/RegenerateEmbeddingsButton';
import { useRegenerateEmbeddings } from '@/common/hooks/useRegenerateEmbeddings';
import TagExtractionModal from './_components/TagExtractionModal';
import TagSuggestModal from './_components/TagSuggestModal';
import TagChecklist from './_components/TagChecklist';

type Chunk = {
  _id: string;
  id: string;
  pageContent: string;
  metadata: {
    tagIds: string[];
    source: string;
  };
  createdAt: string;
  updatedAt: string;
};

type ChunkListResponse = {
  chunks: Chunk[];
  total: number;
};

type SearchMode = 'text' | 'semantic';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  });

const truncate = (text: string, max = 100) =>
  text.length > max ? text.slice(0, max) + '…' : text;

function ChunkActionsMenu({
  onGenerateTags,
  onEdit,
  onDelete,
}: {
  onGenerateTags: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuWidth = 176;
  const menuHeight = 132;

  const updatePosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < menuHeight + 8
        ? Math.max(8, rect.top - menuHeight - 4)
        : rect.bottom + 4;
    setPosition({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition]);

  const runAction = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Chunk actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) updatePosition();
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center justify-center w-8 h-8 rounded text-foreground/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="w-5 h-5"
          aria-hidden="true"
        >
          <path d="M6 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm5.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm5.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z" />
        </svg>
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: position.top, left: position.left, width: menuWidth }}
          className="fixed z-50 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onGenerateTags)}
            className="w-full px-3 py-2 text-left text-sm text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors"
          >
            Generate Tags
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onEdit)}
            className="w-full px-3 py-2 text-left text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
          >
            Edit
          </button>
          <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onDelete)}
            className="w-full px-3 py-2 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
          >
            Delete
          </button>
        </div>
      )}
    </>
  );
}

export default function ChunksPage() {
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [searchMode, setSearchMode] = useState<SearchMode>('text');
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({
    tagId: '' as string,
    source: '' as string,
    search: '' as string,
  });
  const [tags, setTags] = useState<Tag[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingChunk, setEditingChunk] = useState<Chunk | null>(null);
  const [tagExtractionChunk, setTagExtractionChunk] = useState<Chunk | null>(null);
  const [tagSuggestOpen, setTagSuggestOpen] = useState(false);
  const [formData, setFormData] = useState<{ id?: string; pageContent: string; tagIds: string[]; source: string }>({
    pageContent: '',
    tagIds: [],
    source: '',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const {
    regenerating,
    result: regenerateResult,
    regenerate: handleRegenerate,
  } = useRegenerateEmbeddings('/api/admin/chunks/embeddings/regenerate');

  const fetchChunks = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        pageSize: pageSize.toString(),
      });
      if (filters.tagId) params.set('tagId', filters.tagId);
      if (filters.source) params.set('source', filters.source);
      if (filters.search) params.set('search', filters.search);
      if (searchMode === 'semantic') params.set('searchMode', 'semantic');

      const res = await fetch(`/api/admin/chunks?${params}`, { credentials: 'include' });
      if (res.ok) {
        const data: ChunkListResponse = await res.json();
        setChunks(data.chunks);
        setTotal(data.total);
        setError('');
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Failed to fetch chunks');
      }
    } catch (error) {
      console.error('Failed to fetch chunks:', error);
      setError('Failed to fetch chunks');
    } finally {
      setLoading(false);
    }
  }, [page, filters, searchMode]);

  const fetchSources = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/chunks/sources', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setSources(data.sources || []);
      }
    } catch (error) {
      console.error('Failed to fetch sources:', error);
    }
  }, []);

  const fetchTags = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/tags', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setTags(data.tags || []);
      }
    } catch (error) {
      console.error('Failed to fetch tags:', error);
    }
  }, []);

  useEffect(() => {
    fetchChunks();
    fetchSources();
    fetchTags();
  }, [fetchChunks, fetchSources, fetchTags]);

  useEffect(() => {
    if (searchInput === filters.search) return;
    const timer = setTimeout(() => {
      setFilters((prev) => ({ ...prev, search: searchInput }));
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, filters.search]);

  const handleFilterChange = (key: keyof typeof filters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const handleSearchModeChange = (mode: SearchMode) => {
    setSearchMode(mode);
    setFilters((prev) => (prev.search === searchInput ? prev : { ...prev, search: searchInput }));
    setPage(1);
  };

  const openCreateModal = () => {
    setEditingChunk(null);
    setFormData({ pageContent: '', tagIds: [], source: '' });
    setFormErrors({});
    setTagSuggestOpen(false);
    setShowModal(true);
  };

  const openEditModal = (chunk: Chunk) => {
    setEditingChunk(chunk);
    setFormData({
      id: chunk.id,
      pageContent: chunk.pageContent,
      tagIds: chunk.metadata.tagIds,
      source: chunk.metadata.source,
    });
    setFormErrors({});
    setTagSuggestOpen(false);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingChunk(null);
    setTagSuggestOpen(false);
  };

  const handleFormChange = (field: string, value: string | string[]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.pageContent.trim()) errors.pageContent = 'Content is required';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const isCreate = !editingChunk;
      const url = editingChunk ? `/api/admin/chunks/${editingChunk.id}` : '/api/admin/chunks';
      const method = editingChunk ? 'PUT' : 'POST';
      
      const body: Record<string, unknown> = {
        pageContent: formData.pageContent,
        metadata: {
          tagIds: formData.tagIds,
          source: formData.source,
        },
      };
      // Only include ID on update (for reference), not on create
      if (!isCreate) {
        body.id = editingChunk!.id;
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });

      if (res.ok) {
        closeModal();
        fetchChunks();
      } else {
        const data = await res.json();
        setFormErrors({ submit: data.error || 'Operation failed' });
      }
    } catch (error) {
      setFormErrors({ submit: 'Operation failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this chunk?')) return;

    try {
      const res = await fetch(`/api/admin/chunks/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        fetchChunks();
      } else {
        alert('Failed to delete chunk');
      }
    } catch (error) {
      alert('Failed to delete chunk');
    }
  };

  const tagsById = new Map(tags.map((tag) => [tag._id, tag]));
  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col gap-3 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-foreground">Chunks Management</h1>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <RegenerateEmbeddingsButton regenerating={regenerating} onClick={handleRegenerate} />
          <button
            onClick={openCreateModal}
            className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            Add Chunk
          </button>
        </div>
      </div>

      <RegenerateEmbeddingsStatus result={regenerateResult} />

      {/* Filters */}
      <div className="mb-6 flex flex-wrap gap-4 bg-slate-50 dark:bg-slate-800 p-4 rounded-lg">
        <div className="flex-1 min-w-[240px]">
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-sm font-medium text-foreground/70">Search</label>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden text-xs">
              {(['text', 'semantic'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleSearchModeChange(mode)}
                  aria-pressed={searchMode === mode}
                  className={`px-2.5 py-1 transition-colors ${
                    searchMode === mode
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-700 text-foreground/70 hover:bg-slate-100 dark:hover:bg-slate-600'
                  }`}
                >
                  {mode === 'text' ? 'Text' : 'Semantic'}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={searchMode === 'semantic' ? 'Search by meaning...' : 'Search in content...'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {searchMode === 'semantic' && (
            <p className="mt-1 text-xs text-foreground/50">
              Closest matches by relevance (up to {pageSize}, no pagination).
            </p>
          )}
        </div>
        <div className="min-w-[180px]">
          <label className="block text-sm font-medium text-foreground/70 mb-1">Tag</label>
          <select
            value={filters.tagId}
            onChange={(e) => handleFilterChange('tagId', e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Tags</option>
            {tags.map((tag) => (
              <option key={tag._id} value={tag._id}>
                {tag.name} ({tag.slug})
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px]">
          <label className="block text-sm font-medium text-foreground/70 mb-1">Source</label>
          <select
            value={filters.source}
            onChange={(e) => handleFilterChange('source', e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Sources</option>
            {sources.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
          {error}
        </div>
      )}

      {/* Chunks List */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-foreground/60">Loading chunks…</div>
        ) : chunks.length === 0 ? (
          <div className="p-8 text-center text-foreground/60">No chunks found.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="px-4 py-3 text-left text-sm font-medium text-foreground/70">Content Preview</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-foreground/70">Tags</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-foreground/70">Source</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-foreground/70">Updated</th>
                    <th className="px-4 py-3 text-right text-sm font-medium text-foreground/70">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {chunks.map((chunk) => (
                    <tr key={chunk._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3 text-sm text-foreground/70 max-w-md">
                        {truncate(chunk.pageContent.replace(/\n/g, ' '))}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {chunk.metadata.tagIds.map((id) => tagsById.get(id)).filter((tag): tag is Tag => Boolean(tag)).map((tag) => (
                            <span
                              key={tag._id}
                              title={tag.description}
                              className="px-2 py-0.5 text-xs bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 rounded"
                            >
                              {tag.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-foreground/70">{chunk.metadata.source}</td>
                      <td className="px-4 py-3 text-sm text-foreground/50">{formatDate(chunk.updatedAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <ChunkActionsMenu
                          onGenerateTags={() => setTagExtractionChunk(chunk)}
                          onEdit={() => openEditModal(chunk)}
                          onDelete={() => handleDelete(chunk.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-sm text-foreground/60">
                  Page {page} of {totalPages} ({total} total)
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {tagExtractionChunk && (
        <TagExtractionModal
          chunkId={tagExtractionChunk.id}
          pageContent={tagExtractionChunk.pageContent}
          tags={tags}
          onClose={() => setTagExtractionChunk(null)}
          onApplied={async () => {
            await Promise.all([fetchChunks(), fetchTags()]);
          }}
        />
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <h2 className="text-xl font-bold text-foreground">
                {editingChunk ? 'Edit Chunk' : 'Create Chunk'}
              </h2>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-6">
              {formErrors.submit && (
                <div className="text-red-600 dark:text-red-400 text-sm">{formErrors.submit}</div>
              )}

              {editingChunk && (
                <div>
                  <label className="block text-sm font-medium text-foreground/70 mb-1">ID</label>
                  <input
                    type="text"
                    value={formData.id}
                    readOnly
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-100 dark:bg-slate-800 text-foreground/60 font-mono text-sm"
                  />
                  <p className="mt-1 text-xs text-foreground/50">Auto-generated on create</p>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1">Content</label>
                <textarea
                  value={formData.pageContent}
                  onChange={(e) => handleFormChange('pageContent', e.target.value)}
                  rows={8}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-sm"
                />
                {formErrors.pageContent && <p className="mt-1 text-sm text-red-600 dark:text-red-400">{formErrors.pageContent}</p>}
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 mb-1">
                  <label className="block text-sm font-medium text-foreground/70">
                    Tags <span className="font-normal text-foreground/40">(optional)</span>
                  </label>
                  {editingChunk && (
                    <button
                      type="button"
                      onClick={() => setTagSuggestOpen(true)}
                      disabled={!formData.pageContent.trim()}
                      title={!formData.pageContent.trim() ? 'Enter chunk content first' : undefined}
                      className="px-3 py-1.5 text-sm border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Suggest Tags
                    </button>
                  )}
                </div>
                {tags.length === 0 ? (
                  <p className="text-sm text-foreground/60">
                    No tags available. Create tags in the Tags page first.
                  </p>
                ) : (
                  <TagChecklist
                    tags={tags}
                    selectedIds={formData.tagIds}
                    onToggle={(tagId) =>
                      handleFormChange(
                        'tagIds',
                        formData.tagIds.includes(tagId)
                          ? formData.tagIds.filter((id) => id !== tagId)
                          : [...formData.tagIds, tagId]
                      )
                    }
                  />
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1">
                  Source <span className="font-normal text-foreground/40">(optional)</span>
                </label>
                <input
                  type="text"
                  value={formData.source}
                  onChange={(e) => handleFormChange('source', e.target.value)}
                  list="sources"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="sources">
                  {sources.map((source) => (
                    <option key={source} value={source} />
                  ))}
                </datalist>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-foreground hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Saving…' : editingChunk ? 'Update' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showModal && tagSuggestOpen && (
        <TagSuggestModal
          text={formData.pageContent}
          currentTagIds={formData.tagIds}
          tags={tags}
          onClose={() => setTagSuggestOpen(false)}
          onApplied={async (tagIds) => {
            setFormData((prev) => ({
              ...prev,
              tagIds: [...new Set([...prev.tagIds, ...tagIds])],
            }));
            await fetchTags();
          }}
        />
      )}
    </div>
  );
}