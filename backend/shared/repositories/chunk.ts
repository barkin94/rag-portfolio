import { ObjectId, type Document as MongoDocument } from 'mongodb';
import { vectorStore } from '../vector/embeddings';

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

export async function findChunks(
  query: string,
  options: {
    k: number;
    tagIds?: Array<ObjectId | string>;
  }
): Promise<ChunkResult[]> {
  const objectIds = (options.tagIds ?? []).flatMap((id) => {
    const oid = id instanceof ObjectId ? id : ObjectId.isValid(id) ? new ObjectId(id) : null;
    return oid ? [oid] : [];
  });
  const filter: MongoDBAtlasFilter = objectIds.length > 0
    ? { preFilter: { tagIds: { $in: objectIds } } }
    : {};

  const results = await vectorStore.similaritySearch(query, options.k, filter);

  return results.map(doc => ({
    text: doc.pageContent,
    metadata: doc.metadata as ChunkResult['metadata'],
    _id: doc.id,
  }));
}
