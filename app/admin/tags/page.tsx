'use client';

import React, { useState, useEffect, useCallback } from 'react';
import type { Tag } from '@/backend/shared/types';
import RegenerateEmbeddingsButton, { RegenerateEmbeddingsStatus } from '@/common/components/RegenerateEmbeddingsButton';
import { useRegenerateEmbeddings } from '@/common/hooks/useRegenerateEmbeddings';

type TagWithUsage = Tag & { chunkCount: number };

export default function TagsPage() {
  const [tags, setTags] = useState<TagWithUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<TagWithUsage | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const {
    regenerating,
    result: regenerateResult,
    regenerate: handleRegenerate,
  } = useRegenerateEmbeddings('/api/admin/tags/embeddings/regenerate');

  const fetchTags = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/tags', { credentials: 'include' });
      if (res.ok) setTags((await res.json()).tags ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  const openModal = (tag?: TagWithUsage) => {
    setEditing(tag ?? null);
    setForm({ name: tag?.name ?? '', description: tag?.description ?? '' });
    setError('');
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(editing ? `/api/admin/tags/${editing._id}` : '/api/admin/tags', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? 'Operation failed');
        return;
      }
      setShowModal(false);
      setEditing(null);
      await fetchTags();
    } catch {
      setError('Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (tag: TagWithUsage) => {
    const warning = tag.chunkCount
      ? ` It will also be removed from ${tag.chunkCount} chunk(s).`
      : '';
    if (!confirm(`Delete the tag "${tag.name}"?${warning}`)) return;
    setDeletingId(tag._id);
    try {
      const res = await fetch(`/api/admin/tags/${tag._id}`, { method: 'DELETE', credentials: 'include' });
      if (res.ok) await fetchTags();
      else alert((await res.json().catch(() => ({}))).error ?? 'Failed to delete tag');
    } finally {
      setDeletingId(null);
    }
  };

  const inputClass =
    'w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="max-w-7xl mx-auto">
      <div className="flex flex-col gap-3 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-foreground">Tags Management</h1>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <RegenerateEmbeddingsButton regenerating={regenerating} onClick={handleRegenerate} />
          <button
            onClick={() => openModal()}
            className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            Add Tag
          </button>
        </div>
      </div>

      <RegenerateEmbeddingsStatus result={regenerateResult} />

      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-foreground/60">Loading tags…</div>
        ) : tags.length === 0 ? (
          <div className="p-8 text-center text-foreground/60">No tags found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  {['Name', 'Slug', 'Description', 'Chunks'].map((label) => (
                    <th key={label} className="px-4 py-3 text-left text-sm font-medium text-foreground/70">
                      {label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right text-sm font-medium text-foreground/70">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {tags.map((tag) => (
                  <tr key={tag._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3 text-sm font-medium text-foreground">{tag.name}</td>
                    <td className="px-4 py-3 text-sm font-mono text-foreground/70">{tag.slug}</td>
                    <td className="px-4 py-3 text-sm text-foreground/70 max-w-md">{tag.description}</td>
                    <td className="px-4 py-3 text-sm text-foreground/70">{tag.chunkCount}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openModal(tag)}
                          className="px-3 py-1.5 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDelete(tag)}
                          disabled={deletingId === tag._id}
                          className="px-3 py-1.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {deletingId === tag._id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <h2 className="text-xl font-bold text-foreground">{editing ? 'Edit Tag' : 'Create Tag'}</h2>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              {error && <div className="text-red-600 dark:text-red-400 text-sm">{error}</div>}
              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                />
              </div>
              {editing && (
                <div>
                  <label className="block text-sm font-medium text-foreground/70 mb-1">Slug</label>
                  <input type="text" value={editing.slug} readOnly className={`${inputClass} font-mono text-sm`} />
                  <p className="mt-1 text-xs text-foreground/50">Slug is immutable after creation.</p>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1">Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                  placeholder="What kind of information belongs in chunks with this tag?"
                  className={inputClass}
                />
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-foreground hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Saving…' : editing ? 'Update' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
