import { ObjectId, type WithId } from "mongodb";
import mongodbClient from "./client";
import config from "../config";
import { embeddings } from "../vector/embeddings";
import { TAG_SLUGS, type Tag } from "../types";

export type { Tag } from "../types";

export type TagDoc = {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  embedding?: number[];
  createdAt: Date;
  updatedAt: Date;
};

export class TagError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "TagError";
  }
}

export const DEFAULT_TAG_SEEDS = [
  { slug: TAG_SLUGS.GeneralInfo, name: "General Info", description: "Location, summary, preferences" },
  { slug: TAG_SLUGS.Contact, name: "Contact", description: "Email, LinkedIn, GitHub" },
  { slug: TAG_SLUGS.WorkExperience, name: "Work Experience", description: "Roles, companies, achievements" },
  { slug: TAG_SLUGS.Skills, name: "Skills", description: "Tech stack, languages, categories" },
  { slug: TAG_SLUGS.Education, name: "Education", description: "Degrees, certifications" },
  { slug: TAG_SLUGS.Projects, name: "Projects", description: "Portfolio, RAG details" },
  { slug: TAG_SLUGS.Achievements, name: "Achievements", description: "Metrics, awards" },
];

const db = mongodbClient.db(config.MONGODB_DBNAME);
const tagsColl = db.collection<TagDoc>("tags");
const embeddingsColl = db.collection<{ tagIds?: ObjectId[] }>("embeddings");

const TAG_SEARCH_LIMIT = 3;
const TAG_SEARCH_NUM_CANDIDATES = 50;

function toTag(doc: WithId<TagDoc>): Tag {
  return {
    _id: doc._id.toHexString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? "",
    createdAt: doc.createdAt?.toISOString() ?? doc._id.getTimestamp().toISOString(),
    updatedAt: doc.updatedAt?.toISOString() ?? doc._id.getTimestamp().toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

function tagEmbeddingText(tag: { name: string; description?: string }): string {
  return [tag.name, tag.description?.trim()].filter(Boolean).join("\n");
}

async function embedTag(tag: { name: string; description?: string }): Promise<number[]> {
  const [embedding] = await embeddings.embedDocuments([tagEmbeddingText(tag)]);
  return embedding;
}

async function embedTagsBatch(docs: Array<WithId<TagDoc>>): Promise<number> {
  const batchSize = 64;
  let updated = 0;

  for (let i = 0; i < docs.length; i += batchSize) {
    const batch = docs.slice(i, i + batchSize);
    const vectors = await embeddings.embedDocuments(batch.map(tagEmbeddingText));
    const ops = batch.map((doc, index) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { embedding: vectors[index] } },
      },
    }));
    await tagsColl.bulkWrite(ops);
    updated += batch.length;
  }

  return updated;
}

export async function ensureTagIndexes(): Promise<void> {
  await tagsColl.createIndexes([
    { key: { slug: 1 }, name: "tag_slug_unique", unique: true },
    { key: { name: 1 }, name: "tag_name_unique", unique: true },
  ]);
}

export async function listTags(): Promise<Tag[]> {
  const docs = await tagsColl.find({}, { projection: { embedding: 0 } }).sort({ name: 1 }).toArray();
  return docs.map(toTag);
}

export async function getTagById(id: string): Promise<Tag | null> {
  if (!ObjectId.isValid(id)) return null;
  const doc = await tagsColl.findOne({ _id: new ObjectId(id) }, { projection: { embedding: 0 } });
  return doc ? toTag(doc) : null;
}

export async function validateTagIds(ids: string[]): Promise<ObjectId[]> {
  const unique = [...new Set(ids.map(String).filter(Boolean))];
  if (unique.length === 0) return [];

  const invalid = unique.filter((id) => !ObjectId.isValid(id));
  if (invalid.length > 0) {
    throw new TagError(`Invalid tag ID(s): ${invalid.join(", ")}`);
  }

  const objectIds = unique.map((id) => new ObjectId(id));
  if (await tagsColl.countDocuments({ _id: { $in: objectIds } }) !== objectIds.length) {
    throw new TagError("One or more tag IDs do not exist");
  }
  return objectIds;
}

export async function getTagIdMapBySlug(): Promise<Map<string, ObjectId>> {
  const docs = await tagsColl.find({}, { projection: { _id: 1, slug: 1 } }).toArray();
  return new Map(docs.map((doc) => [doc.slug, doc._id]));
}

export type SimilarTag = {
  id: string;
  name: string;
  slug: string;
  description: string;
  score: number;
};

export async function findSimilarTags(
  text: string,
  topK: number,
  offset = 0
): Promise<SimilarTag[]> {
  const query = text.trim();
  if (!query) return [];

  const limit = Math.max(1, Math.floor(topK));
  const skip = Math.max(0, Math.floor(offset));
  const fetchLimit = skip + limit;
  const queryVector = await embeddings.embedQuery(query);
  const rows = await tagsColl
    .aggregate<{
      _id: ObjectId;
      name: string;
      slug: string;
      description?: string;
      score: number;
    }>([
      {
        $vectorSearch: {
          index: config.TAG_SEARCH_INDEX,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(TAG_SEARCH_NUM_CANDIDATES, fetchLimit),
          limit: fetchLimit,
        },
      },
      {
        $project: {
          _id: 1,
          name: 1,
          slug: 1,
          description: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ])
    .toArray();

  return rows
    .sort((a, b) => b.score - a.score)
    .slice(skip, skip + limit)
    .map((row) => ({
      id: row._id.toHexString(),
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      score: row.score,
    }));
}

export async function findRelevantTagsByQuery(
  query: string
): Promise<Array<{ id: ObjectId; name: string; score: number }>> {
  const text = query.trim();
  if (!text) return [];

  const queryVector = await embeddings.embedQuery(text);
  const rows = await tagsColl
    .aggregate<{ _id: ObjectId; name: string; score: number }>([
      {
        $vectorSearch: {
          index: config.TAG_SEARCH_INDEX,
          path: "embedding",
          queryVector,
          numCandidates: TAG_SEARCH_NUM_CANDIDATES,
          limit: TAG_SEARCH_LIMIT,
        },
      },
      { $project: { _id: 1, name: 1, score: { $meta: "vectorSearchScore" } } },
    ])
    .toArray();

  return rows
    .filter((row) => row.score >= config.TAG_SEARCH_MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .map((row) => ({ id: row._id, name: row.name, score: row.score }));
}

export async function backfillTagEmbeddings(): Promise<number> {
  const docs = await tagsColl
    .find({ embedding: { $exists: false } }, { projection: { embedding: 0 } })
    .toArray();
  return embedTagsBatch(docs);
}

export async function regenerateTagEmbeddings(): Promise<{ updated: number; skipped: number }> {
  const docs = await tagsColl.find({}, { projection: { embedding: 0 } }).toArray();
  const pending = docs.filter((doc) => tagEmbeddingText(doc).trim().length > 0);
  const updated = await embedTagsBatch(pending);
  return { updated, skipped: docs.length - pending.length };
}

export async function createTag(input: { name: string; description?: string }): Promise<Tag> {
  const name = input.name?.trim();
  if (!name) throw new TagError("Name is required");
  if (await tagsColl.findOne({ name })) {
    throw new TagError(`A tag named "${name}" already exists`, 409);
  }

  const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!baseSlug) throw new TagError("Name must contain at least one letter or number");

  let slug = baseSlug;
  for (let suffix = 2; await tagsColl.findOne({ slug }); suffix++) {
    slug = `${baseSlug}_${suffix}`;
  }

  const description = (input.description ?? "").trim();
  const now = new Date();
  const doc: TagDoc = {
    _id: new ObjectId(),
    name,
    slug,
    description,
    embedding: await embedTag({ name, description }),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await tagsColl.insertOne(doc);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new TagError("A tag with this name or slug already exists", 409);
    }
    throw error;
  }
  return toTag(doc);
}

export async function updateTag(
  id: string,
  input: { name?: string; description?: string }
): Promise<Tag | null> {
  if (!ObjectId.isValid(id)) return null;
  const oid = new ObjectId(id);
  const existing = await tagsColl.findOne({ _id: oid });
  if (!existing) return null;

  const name = input.name?.trim() ?? existing.name;
  if (!name) throw new TagError("Name is required");
  if (name !== existing.name && await tagsColl.findOne({ name, _id: { $ne: oid } })) {
    throw new TagError(`A tag named "${name}" already exists`, 409);
  }

  const description = input.description?.trim() ?? existing.description;
  const updates: Partial<TagDoc> = { updatedAt: new Date() };
  if (input.name !== undefined) updates.name = name;
  if (input.description !== undefined) updates.description = description;
  if (name !== existing.name || description !== existing.description) {
    updates.embedding = await embedTag({ name, description });
  }

  try {
    await tagsColl.updateOne({ _id: oid }, { $set: updates });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new TagError("A tag with this name already exists", 409);
    }
    throw error;
  }
  return getTagById(id);
}

export async function getChunkCountsByTagId(): Promise<Map<string, number>> {
  const rows = await embeddingsColl
    .aggregate<{ _id: ObjectId; count: number }>([
      { $match: { tagIds: { $exists: true, $ne: [] } } },
      { $unwind: "$tagIds" },
      { $group: { _id: "$tagIds", count: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((row) => [row._id.toHexString(), row.count]));
}

export async function deleteTag(id: string): Promise<{ deleted: boolean; usageCount: number }> {
  if (!ObjectId.isValid(id)) return { deleted: false, usageCount: 0 };
  const oid = new ObjectId(id);
  if (!(await tagsColl.findOne({ _id: oid }))) return { deleted: false, usageCount: 0 };

  const usageCount = await embeddingsColl.countDocuments({ tagIds: oid });
  await embeddingsColl.updateMany({ tagIds: oid }, { $pull: { tagIds: oid } });
  const result = await tagsColl.deleteOne({ _id: oid });
  return { deleted: result.deletedCount > 0, usageCount };
}
