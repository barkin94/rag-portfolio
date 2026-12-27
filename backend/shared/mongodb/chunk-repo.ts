import { ObjectId, type Filter, type WithId } from "mongodb";
import mongodbClient from './client';
import config from '../config';
import { embeddings, vectorStore } from '@/backend/shared/vector/embeddings';
import type { ChunkFilter, ChunkResponse } from '@/backend/features/admin/chunk-types';
import { validateTagIds } from './tag-repo';

const db = mongodbClient.db(config.MONGODB_DBNAME);
const embeddingsColl = db.collection("embeddings");

function toTagIds(values: unknown[]): ObjectId[] {
  return values.flatMap((value) =>
    value instanceof ObjectId
      ? [value]
      : typeof value === "string" && ObjectId.isValid(value)
        ? [new ObjectId(value)]
        : []
  );
}

function toResponse(doc: WithId<any>): ChunkResponse {
  const tagIds = toTagIds(Array.isArray(doc.tagIds) ? doc.tagIds : []).map((id) => id.toHexString());
  return {
    _id: doc._id.toHexString(),
    id: doc._id.toHexString(),
    pageContent: doc.text || doc.pageContent,
    metadata: {
      tagIds,
      source: doc.source || doc.metadata?.source || '',
    },
    createdAt: doc.createdAt?.toISOString() || doc._id.getTimestamp().toISOString(),
    updatedAt: doc.updatedAt?.toISOString() || doc._id.getTimestamp().toISOString(),
  };
}

function buildChunkQuery(filter: ChunkFilter): Filter<any> | null {
  const query: Filter<any> = {};
  if (filter.tagId) {
    if (!ObjectId.isValid(filter.tagId)) return null;
    query.tagIds = new ObjectId(filter.tagId);
  }
  if (filter.source) query.source = filter.source;
  const search = filter.search?.trim();
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    query.$or = [{ text: pattern }, { pageContent: pattern }];
  }
  return query;
}

export async function getChunks(filter: ChunkFilter = {}, limit = 100, skip = 0): Promise<ChunkResponse[]> {
  const query = buildChunkQuery(filter);
  if (!query) return [];

  const docs = await embeddingsColl
    .find(query, { projection: { embedding: 0 } })
    .sort({ _id: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
  return docs.map(toResponse);
}

export async function countChunks(filter: ChunkFilter = {}): Promise<number> {
  const query = buildChunkQuery(filter);
  return query ? embeddingsColl.countDocuments(query) : 0;
}

export async function getChunksByIds(ids: string[]): Promise<ChunkResponse[]> {
  if (ids.length === 0) return [];
  const objectIds = ids.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id)] : []));
  if (objectIds.length === 0) return [];
  const docs = await embeddingsColl
    .find({ _id: { $in: objectIds } } as Filter<any>, { projection: { embedding: 0 } })
    .toArray();
  const byId = new Map(docs.map((doc) => [doc._id.toHexString(), toResponse(doc)]));
  return ids.flatMap((id) => {
    const chunk = byId.get(id);
    return chunk ? [chunk] : [];
  });
}

export async function getChunkById(id: string): Promise<ChunkResponse | null> {
  const projection = { embedding: 0 };
  let doc: WithId<any> | null = null;

  if (ObjectId.isValid(id)) {
    doc = await embeddingsColl.findOne({ _id: new ObjectId(id) } as Filter<any>, { projection });
  }
  if (!doc) {
    doc = await embeddingsColl.findOne({
      $or: [{ "metadata.id": id }, { id }],
    } as Filter<any>, { projection });
  }
  return doc ? toResponse(doc) : null;
}

export async function createChunk(input: {
  pageContent: string;
  metadata?: { tagIds?: string[]; source?: string };
}): Promise<ChunkResponse> {
  const tagIds = await validateTagIds(input.metadata?.tagIds ?? []);
  const source = input.metadata?.source ?? '';
  const { Document } = await import('langchain');
  const id = new ObjectId();

  await vectorStore.addDocuments([
    new Document({
      pageContent: input.pageContent,
      metadata: { tagIds, source },
    }),
  ], { ids: [id as any] });

  const created = await embeddingsColl.findOne({ _id: id } as Filter<any>, { projection: { embedding: 0 } });
  if (!created) throw new Error("Failed to create chunk");
  return toResponse(created);
}

export async function updateChunk(id: string, input: {
  pageContent?: string;
  metadata?: { tagIds?: string[]; source?: string };
}): Promise<ChunkResponse | null> {
  if (!ObjectId.isValid(id)) return null;
  const oid = new ObjectId(id);
  const existing = await embeddingsColl.findOne({ _id: oid } as Filter<any>, { projection: { embedding: 0 } });
  if (!existing) return null;

  if (input.pageContent === undefined) {
    const updates: Record<string, unknown> = {};
    if (input.metadata?.tagIds !== undefined) updates.tagIds = await validateTagIds(input.metadata.tagIds);
    if (input.metadata?.source !== undefined) updates.source = input.metadata.source;
    if (Object.keys(updates).length === 0) return toResponse(existing);

    await embeddingsColl.updateOne({ _id: oid } as Filter<any>, {
      $set: { ...updates, updatedAt: new Date() },
    });
    const result = await embeddingsColl.findOne({ _id: oid } as Filter<any>, { projection: { embedding: 0 } });
    return result ? toResponse(result) : null;
  }

  const { Document } = await import('langchain');
  const tagIds = input.metadata?.tagIds !== undefined
    ? await validateTagIds(input.metadata.tagIds)
    : toTagIds(Array.isArray(existing.tagIds) ? existing.tagIds : []);
  const doc = new Document({
    pageContent: input.pageContent,
    metadata: {
      tagIds,
      source: input.metadata?.source ?? existing.source ?? existing.metadata?.source ?? '',
    },
    id: oid.toHexString(),
  });

  await vectorStore.addDocuments([doc], { ids: [oid as any] });
  const result = await embeddingsColl.findOne({ _id: oid } as Filter<any>, { projection: { embedding: 0 } });
  return result ? toResponse(result) : null;
}

export async function deleteChunk(id: string): Promise<boolean> {
  try {
    await vectorStore.delete({ ids: [new ObjectId(id) as any] });
    return true;
  } catch (error) {
    const result = await embeddingsColl.deleteOne({ _id: new ObjectId(id) } as Filter<any>);
    return result.deletedCount > 0;
  }
}

export async function regenerateChunkEmbeddings(): Promise<{ updated: number; skipped: number }> {
  const docs = await embeddingsColl.find({}, { projection: { embedding: 0 } }).toArray();
  const pending: { _id: unknown; text: string }[] = [];
  let skipped = 0;

  for (const doc of docs) {
    const text = (typeof doc.text === 'string' && doc.text) || doc.pageContent;
    if (typeof text !== 'string' || !text.trim()) {
      skipped++;
      continue;
    }
    pending.push({ _id: doc._id, text });
  }

  const batchSize = 64;
  const vectors: number[][] = [];
  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize);
    vectors.push(...await embeddings.embedDocuments(batch.map((item) => item.text)));
  }

  let updated = 0;
  for (let i = 0; i < pending.length; i += batchSize) {
    const ops = pending.slice(i, i + batchSize).map((item, j) => ({
      updateOne: {
        filter: { _id: item._id },
        update: { $set: { embedding: vectors[i + j] } },
      },
    }));
    await embeddingsColl.bulkWrite(ops as any);
    updated += ops.length;
  }

  return { updated, skipped };
}

export async function chunkExists(id: string): Promise<boolean> {
  if (ObjectId.isValid(id)) {
    const count = await embeddingsColl.countDocuments({ _id: new ObjectId(id) } as Filter<any>, { limit: 1 });
    if (count > 0) return true;
  }
  const count = await embeddingsColl.countDocuments({
    $or: [{ "metadata.id": id }, { id }],
  } as Filter<any>, { limit: 1 });
  return count > 0;
}

export async function getAllSources(): Promise<string[]> {
  return embeddingsColl.distinct("source");
}
