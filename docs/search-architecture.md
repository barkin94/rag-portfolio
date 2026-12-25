# Search Architecture

This document describes how the AMA chat retrieves facts from Barkin's knowledge base, how tags and chunks are selected, and how retrieval behavior can be tuned through environment configuration.

## High-Level Overview

Retrieval is server-side and uses MongoDB Atlas Vector Search. The chat LLM does not choose tags; it only calls the `get_info` tool with:

- `query` — the user's question or semantic search string
- `expandingKeywords` — synonyms, related terms, or acronyms for recall

The LLM does not choose the number of chunks returned. That is controlled server-side: retrieval starts at `RETRIEVAL_K` chunks, guarantees at least one chunk for every selected tag when matching chunks exist, and expands the tail up to a cap of `12` while candidate scores stay close to the base result's lowest score.

The total search query is:

```text
`${query} ${expandingKeywords}`.trim()
```

The retrieval flow is:

1. Find semantically relevant tags for the search query.
2. Convert tag relevance scores into normalized tag weights.
3. Search chunks, filtered by selected tags when available, using vector similarity.
4. Overfetch chunk candidates and rerank them using both chunk similarity and tag weight.
5. Reserve at least one slot per selected tag and fill the base result to `RETRIEVAL_K`.
6. Expand the score tail up to the maximum result count while scores stay close.
7. Return the selected chunks, ordered by reranked score, to the chat agent.

If tag selection fails or produces no matching chunks, retrieval falls back to unfiltered chunk search.

## Data Model and Indexes

### Tags

Tags are stored in the MongoDB `tags` collection:

```text
{
  _id: ObjectId,
  name: string,
  slug: string,
  description: string,
  embedding?: number[],
  createdAt: Date,
  updatedAt: Date
}
```

- Tag embeddings are generated from `name + description`.
- Creating or updating a tag regenerates its embedding when the name or description changes.
- Deleting a tag removes its ID from all chunk documents before deleting the tag.
- Tag embeddings are stored on the `embedding` field and searched through the Atlas index named by `TAG_SEARCH_INDEX` (default `tags_index`).

### Chunks

Chunks are stored in the MongoDB `embeddings` collection. Relevant fields include:

```text
{
  _id: ObjectId,
  text: string,
  embedding: number[],
  tagIds: ObjectId[],
  source: string
}
```

- Chunks reference tags by `tagIds`, not by tag slug or name.
- Chunk vector search uses the Atlas index named by `MONGODB_ATLAS_INDEX_NAME` (default `embeddings_index`).
- The chunk index must map:
  - `embedding` as `knnVector` with the configured embedding dimensions and `cosine` similarity
  - `tagIds` as `objectId` so tag prefiltering works
  - `text` as `string`

### Required Atlas Indexes

`tags_index` (or `TAG_SEARCH_INDEX`) on the `tags` collection:

```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "embedding": {
        "type": "knnVector",
        "dimensions": 2048,
        "similarity": "cosine"
      }
    }
  }
}
```

`embeddings_index` (or `MONGODB_ATLAS_INDEX_NAME`) on the `embeddings` collection:

```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "embedding": {
        "type": "knnVector",
        "dimensions": 2048,
        "similarity": "cosine"
      },
      "tagIds": {
        "type": "objectId"
      },
      "text": {
        "type": "string"
      }
    }
  }
}
```

The embedding dimensions must match `EMBEDDING_DIMENSIONS` when it is configured and the model's actual output dimensions.

## Tag Retrieval

Implemented in `backend/shared/mongodb/tag-repo.ts` (`findRelevantTagsByQuery`) and converted to weights in `backend/features/chat/retrieval.ts`.

For a non-empty search query:

1. The query is embedded with the configured embedding model.
2. Atlas `$vectorSearch` searches tag embeddings using:
   - index: config `TAG_SEARCH_INDEX`
   - path: `embedding`
   - `limit`: internal constant `3`
   - `numCandidates`: internal constant `50`
3. Results below `TAG_SEARCH_MIN_SCORE` are discarded.
4. Remaining tags are sorted by descending relevance score.

The function returns:

```text
Array<{ id: ObjectId, name: string, score: number }>
```

### Tag Weights

Tag scores are converted into normalized weights in `toTagWeights`:

- No tags: no weighted tag search; chunk retrieval is unfiltered.
- One tag: that tag receives weight `1`.
- Multiple tags:

```text
range  = max(topScore - TAG_SEARCH_MIN_SCORE + 0.01, 0.01)
weight = clamp(1 - (topScore - score) / range, 0.05, 1)
```

The highest-scoring tag therefore gets weight `1`, and lower-scoring tags decay toward the internal floor `0.05`.

## Chunk Retrieval and Reranking

Implemented in `backend/shared/repositories/chunk.ts` (`findChunks`).

### Unfiltered Search

When no weighted tags are available, chunks are retrieved directly with vector similarity:

```text
vectorStore.similaritySearch(query, RETRIEVAL_K, {})
```

### Tag-Filtered Weighted Search

When weighted tags are available:

1. The selected tag IDs are converted to a MongoDB Atlas prefilter:

```javascript
preFilter: { tagIds: { $in: selectedTagObjectIds } }
```

2. Candidate chunks are overfetched internally so reranking and tail expansion have enough material:

```text
maxK = max(RETRIEVAL_K, 12)
candidateK = max(maxK * 3, 20)
```

3. Chunks and similarity scores are retrieved with `similaritySearchWithScore(query, candidateK, filter)`.

4. Each chunk's tag weight is the **maximum** weight among its `tagIds` that appear in the selected tag weights. Taking the maximum avoids favoring chunks merely because they have more tags.

5. Each candidate receives a reranked score:

```text
finalScore = chunkSimilarity * (1 + TAG_WEIGHT_BOOST * tagWeight)
```

Chunk similarity remains the primary signal; tag weight only provides a bounded boost.

6. Candidates are sorted by descending `finalScore`.

7. **Tag coverage:** For every selected tag that still has a matching candidate, the highest-ranked candidate carrying that tag is reserved. This prevents a lower-priority selected tag from being completely eliminated by the weighted ranking, the tail cutoff, or the result cap.

8. **Base selection:** Remaining slots are filled with the highest-ranked unselected candidates until the result contains `RETRIEVAL_K` chunks, or runs out of candidates or reaches the cap.

9. **Score-tail expansion:** Additional candidates are added in rank order while their score stays close to the base result:

```text
referenceScore = finalScore of the RETRIEVAL_K-th ranked candidate
tailThreshold  = referenceScore * 0.85
```

Candidates with `finalScore >= tailThreshold` are added up to `maxK`. Reserved tag-coverage candidates are kept even if their score is below the tail threshold.

10. The final selection is returned ordered by descending `finalScore`.

The overfetch count is internal only. The final number of chunks returned is controlled server-side by `RETRIEVAL_K`, tag coverage, and score-tail expansion, and cannot be changed by the LLM.

## Fallback and Error Behavior

- If tag selection throws an error, retrieval logs a warning and searches chunks unfiltered.
- If weighted tag-filtered search returns zero chunks and tags were selected, retrieval retries unfiltered chunk search.
- If the final result set is empty, the tool returns:

```text
No specific records found for those topics. Try a broader search.
```

- If an unexpected error occurs during retrieval, the tool logs the error and returns:

```text
I encountered an error accessing my knowledge base.
```

## Tunable Configuration

All retrieval settings live in `backend/shared/config.ts`, the single backend environment config entry point. They are read from environment variables and validated with Zod at process startup. Changing `.env` requires restarting the server. The defaults preserve prior behavior when the new variables are absent.

Example `.env` entries:

```bash
TAG_SEARCH_INDEX=tags_index
TAG_SEARCH_MIN_SCORE=0.82
TAG_WEIGHT_BOOST=0.15
RETRIEVAL_K=6
LOG_RETRIEVED_CHUNKS=false
```

### Tag Selection Settings

| Variable | Default | Validation | Effect |
| --- | --- | --- | --- |
| `TAG_SEARCH_INDEX` | `tags_index` | non-empty string | Name of the Atlas vector search index on `tags.embedding`. Change if the index uses a different name. |
| `TAG_SEARCH_MIN_SCORE` | `0.82` | number 0..1 | Minimum tag vector similarity score to keep a tag. Also acts as the baseline for weight normalization. Higher values are stricter and select fewer tags. |

### Ranking and Overfetch Settings

| Variable | Default | Validation | Effect |
| --- | --- | --- | --- |
| `TAG_WEIGHT_BOOST` | `0.15` | number >= 0 | Multiplier controlling how strongly tag weight boosts chunk similarity: `score * (1 + boost * tagWeight)`. `0` disables tag-weight reranking while still filtering chunks by selected tags. |

The remaining retrieval internals are fixed constants in code:

- Tag search returns at most `3` tags from `50` Atlas candidates.
- Tag weights use an epsilon of `0.01` and a minimum weight of `0.05`.
- Tag coverage reserves at least one candidate per selected tag when available.
- Score-tail expansion keeps candidates scoring at least `85%` of the `RETRIEVAL_K`-th candidate's score and caps the result at `max(RETRIEVAL_K, 12)`.
- Weighted chunk retrieval overfetches candidates using `max(max(RETRIEVAL_K, 12) * 3, 20)`.

### Result Count Settings

| Variable | Default | Validation | Effect |
| --- | --- | --- | --- |
| `RETRIEVAL_K` | `6` | integer >= 1 | Base number of chunks returned by `get_info`. Score-tail expansion can raise the final count up to `max(RETRIEVAL_K, 12)`, and tag coverage can add slots when needed. Controlled server-side; the LLM cannot override it. |

### Logging Settings

| Variable | Default | Validation | Effect |
| --- | --- | --- | --- |
| `LOG_RETRIEVED_CHUNKS` | `false` | `true` or `false` | When `true`, logs the search query, selected tags (ID, name, similarity score, weight), and final chunks sent to the LLM (ID, source, and text) at info level. |

## Related Existing Config

These settings are not new retrieval tuning knobs, but they affect the vector search infrastructure:

| Variable | Default | Effect |
| --- | --- | --- |
| `EMBEDDING_MODEL` | `nvidia/nemotron-3.5-embed-1b` | Model used to embed queries, chunks, and tags. |
| `EMBEDDING_DIMENSIONS` | optional | Embedding vector dimensions; must match the Atlas index `dimensions` fields. |
| `EMBEDDING_BASE_URL` | `https://openrouter.ai/api/v1` | OpenAI-compatible embeddings endpoint. |
| `MONGODB_ATLAS_INDEX_NAME` | `embeddings_index` | Atlas vector search index used for chunk retrieval. |

## Key Source Files

- `backend/shared/config.ts` — environment config and retrieval tunables
- `backend/shared/vector/embeddings.ts` — embedding client and Atlas vector store
- `backend/shared/mongodb/tag-repo.ts` — tag CRUD, tag embeddings, tag vector search
- `backend/shared/repositories/chunk.ts` — chunk vector search, overfetching, weighted reranking, tag coverage, and score-tail expansion
- `backend/features/chat/retrieval.ts` — `get_info` tool orchestration, tag weighting, fallbacks, and result count configuration
- `backend/features/chat/agent.ts` — chat agent prompt and tool registration
- `backend/scripts/migrate-tags.ts` — tag seeding, legacy migration, and embedding backfill
