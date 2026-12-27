import { ObjectId } from 'mongodb';
import * as mongodb from '@/backend/shared/mongodb';
import { findChunks } from '@/backend/shared/repositories/chunk';
import type {
  ChunkCreateInput,
  ChunkUpdateInput,
  ChunkFilter,
  ChunkListResponse,
  ChunkResponse,
} from './chunk-types';

// `source` is not a mapped filter field in the Atlas vector index, so
// over-fetch and filter source after hydrating the matched chunks.
const SOURCE_OVERFETCH_MULTIPLIER = 3;

async function semanticSearchChunks(
  query: string,
  filter: ChunkFilter,
  limit: number
): Promise<ChunkResponse[]> {
  if (filter.tagId && !ObjectId.isValid(filter.tagId)) return [];

  const results = await findChunks(query, {
    k: filter.source ? limit * SOURCE_OVERFETCH_MULTIPLIER : limit,
    tagWeights: filter.tagId ? [{ id: filter.tagId, weight: 1 }] : undefined,
  });
  const ids = results.flatMap((result) => (result._id ? [result._id] : []));
  const chunks = await mongodb.getChunksByIds(ids);
  const filtered = filter.source
    ? chunks.filter((chunk) => chunk.metadata.source === filter.source)
    : chunks;
  return filtered.slice(0, limit);
}

export async function listChunks(
  filter: ChunkFilter = {},
  page = 1,
  pageSize = 20
): Promise<ChunkListResponse> {
  const search = filter.search?.trim();
  if (search && filter.searchMode === 'semantic') {
    const chunks = await semanticSearchChunks(search, filter, pageSize);
    return { chunks, total: chunks.length };
  }

  const skip = (page - 1) * pageSize;
  const [chunks, total] = await Promise.all([
    mongodb.getChunks(filter, pageSize, skip),
    mongodb.countChunks(filter),
  ]);
  return { chunks, total };
}

export async function getChunk(id: string): Promise<ChunkResponse | null> {
  return mongodb.getChunkById(id);
}

export async function createChunk(input: ChunkCreateInput): Promise<ChunkResponse> {
  return mongodb.createChunk(input);
}

export async function updateChunk(id: string, input: ChunkUpdateInput): Promise<ChunkResponse | null> {
  return mongodb.updateChunk(id, input);
}

export async function deleteChunk(id: string): Promise<boolean> {
  return mongodb.deleteChunk(id);
}

export async function regenerateChunkEmbeddings(): Promise<{ updated: number; skipped: number }> {
  return mongodb.regenerateChunkEmbeddings();
}

export async function getSources(): Promise<string[]> {
  return mongodb.getAllSources();
}