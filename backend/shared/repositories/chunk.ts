import { ObjectId, type Document as MongoDocument } from 'mongodb';
import { vectorStore } from '../vector/embeddings';
import config from '../config';

interface ChunkResult {
  text: string;
  metadata: {
    tagIds?: unknown[];
    source: string;
    [key: string]: unknown;
  };
  _id?: string;
}

type MongoDBAtlasFilter = {
  preFilter?: MongoDocument;
  postFilterPipeline?: MongoDocument[];
  includeEmbeddings?: boolean;
} & MongoDocument;

type TagWeight = { id: ObjectId | string; weight: number };

const CHUNK_CANDIDATE_MULTIPLIER = 3;
const CHUNK_MIN_CANDIDATES = 20;
const MAX_RETRIEVAL_K = 12;
const SCORE_TAIL_RATIO = 0.85;

function toObjectId(id: ObjectId | string): ObjectId | null {
  if (id instanceof ObjectId) return id;
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

function tagIdKey(value: unknown): string | null {
  if (value instanceof ObjectId) return value.toHexString();
  if (typeof value === 'string') {
    return ObjectId.isValid(value) ? new ObjectId(value).toHexString() : value;
  }
  return null;
}

function toChunkResult(doc: { pageContent: string; metadata: unknown; id?: string }): ChunkResult {
  const metadata = doc.metadata as ChunkResult['metadata'];
  const rawId = metadata?._id;
  const metadataId =
    rawId instanceof ObjectId
      ? rawId.toHexString()
      : typeof rawId === 'string'
        ? rawId
        : undefined;
  return {
    text: doc.pageContent,
    metadata,
    _id: doc.id ?? metadataId,
  };
}

export async function findChunks(
  query: string,
  options: {
    k: number;
    tagWeights?: TagWeight[];
  }
): Promise<ChunkResult[]> {
  const weightsById = new Map<string, number>();
  for (const { id, weight } of options.tagWeights ?? []) {
    const oid = toObjectId(id);
    if (!oid) continue;
    const key = oid.toHexString();
    weightsById.set(key, Math.max(weightsById.get(key) ?? 0, weight));
  }

  if (weightsById.size === 0) {
    const results = await vectorStore.similaritySearch(query, options.k, {});
    return results.map(toChunkResult);
  }

  const maxK = Math.max(options.k, MAX_RETRIEVAL_K);
  const candidateK = Math.max(
    maxK * CHUNK_CANDIDATE_MULTIPLIER,
    CHUNK_MIN_CANDIDATES
  );
  const filter: MongoDBAtlasFilter = {
    preFilter: {
      tagIds: { $in: [...weightsById.keys()].map((id) => new ObjectId(id)) },
    },
  };
  const results = await vectorStore.similaritySearchWithScore(query, candidateK, filter);

  const scored = results
    .map(([doc, score]) => {
      const rawTagIds = Array.isArray(doc.metadata.tagIds) ? doc.metadata.tagIds : [];
      let tagWeight = 0;
      const matchedTagIds = new Set<string>();
      for (const value of rawTagIds) {
        const key = tagIdKey(value);
        if (!key) continue;
        const weight = weightsById.get(key);
        if (weight === undefined) continue;
        tagWeight = Math.max(tagWeight, weight);
        matchedTagIds.add(key);
      }
      return {
        doc,
        finalScore: score * (1 + config.TAG_WEIGHT_BOOST * tagWeight),
        matchedTagIds,
      };
    })
    .sort((a, b) => b.finalScore - a.finalScore);

  const selectedIndices = new Set<number>();
  const representedTags = new Set<string>();

  // Reserve the best candidate for each selected tag so no selected tag is
  // completely dropped by the weighted ranking or tail cutoff.
  for (const tagId of weightsById.keys()) {
    if (representedTags.has(tagId) || selectedIndices.size >= maxK) continue;
    const index = scored.findIndex(
      (candidate, candidateIndex) =>
        !selectedIndices.has(candidateIndex) &&
        candidate.matchedTagIds.has(tagId)
    );
    if (index === -1) continue;
    selectedIndices.add(index);
    for (const matchedId of scored[index].matchedTagIds) {
      representedTags.add(matchedId);
    }
  }

  // Fill the base result with the highest-ranked remaining candidates.
  for (let index = 0; index < scored.length && selectedIndices.size < options.k; index++) {
    if (selectedIndices.has(index)) continue;
    selectedIndices.add(index);
    for (const matchedId of scored[index].matchedTagIds) {
      representedTags.add(matchedId);
    }
  }

  // Expand with additional candidates while their scores remain close to the
  // score of the RETRIEVAL_K-th ranked candidate.
  const referenceIndex = Math.min(options.k - 1, scored.length - 1);
  const tailThreshold = referenceIndex >= 0
    ? scored[referenceIndex].finalScore * SCORE_TAIL_RATIO
    : -Infinity;

  for (let index = 0; index < scored.length && selectedIndices.size < maxK; index++) {
    if (selectedIndices.has(index)) continue;
    if (scored[index].finalScore < tailThreshold) break;
    selectedIndices.add(index);
  }

  return [...selectedIndices]
    .sort((a, b) => a - b)
    .map((index) => toChunkResult(scored[index].doc));
}
