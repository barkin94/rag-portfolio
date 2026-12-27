import config from "@/backend/shared/config";
import logger from "@/backend/shared/logger";
import type { Tag } from "@/backend/shared/types";
import type { ChunkResponse } from "@/backend/features/admin/chunk-types";
import { getChunkById, updateChunk } from "@/backend/shared/mongodb/chunk-repo";
import {
  TagError,
  createTag,
  findSimilarTags,
  listTags,
  validateTagIds,
} from "@/backend/shared/mongodb/tag-repo";
import { extractTagSuggestions } from "./extractor";
import { normalizeTagLabel, tagSimilarityText } from "./normalize";
import {
  resolveTagSuggestions,
  type NewTagCandidate,
  type ResolvedExistingMatch,
} from "./resolver";

export type ExtractedExistingTagMatch = ResolvedExistingMatch & {
  alreadyApplied: boolean;
};

export type ExtractTagsForChunkResult = {
  chunk: ChunkResponse;
  existingMatches: ExtractedExistingTagMatch[];
  newCandidates: NewTagCandidate[];
};

export type ApplyTagsInput = {
  existingTagIds: string[];
  newTags: Array<{ name: string; description?: string }>;
};

export type MappedExistingTag = {
  inputName: string;
  tagId: string;
  name: string;
  matchedBy: "exact" | "similarity";
};

export type ApplyTagsSummary = {
  createdTags: Tag[];
  mappedNewTags: MappedExistingTag[];
  addedTagIds: string[];
};

export type ApplyTagsResult = {
  chunk: ChunkResponse;
  summary: ApplyTagsSummary;
};

type CatalogTag = {
  id: string;
  name: string;
  slug: string;
  description: string;
};

type CatalogState = {
  byNormalized: Map<string, CatalogTag>;
  byId: Map<string, CatalogTag>;
};

function toCatalogTag(tag: Tag): CatalogTag {
  return {
    id: tag._id,
    name: tag.name,
    slug: tag.slug,
    description: tag.description,
  };
}

function addCatalogTag(state: CatalogState, tag: CatalogTag): void {
  state.byId.set(tag.id, tag);
  for (const value of [tag.name, tag.slug]) {
    const key = normalizeTagLabel(value);
    if (key) state.byNormalized.set(key, tag);
  }
}

function buildCatalogState(tags: Tag[]): CatalogState {
  const state: CatalogState = {
    byNormalized: new Map(),
    byId: new Map(),
  };
  for (const tag of tags) {
    addCatalogTag(state, toCatalogTag(tag));
  }
  return state;
}

async function findCatalogMatch(
  state: CatalogState,
  name: string,
  description: string
): Promise<{ tag: CatalogTag; matchedBy: "exact" | "similarity"; score: number } | null> {
  const normalized = normalizeTagLabel(name);
  const exact = normalized ? state.byNormalized.get(normalized) : undefined;
  if (exact) {
    return { tag: exact, matchedBy: "exact", score: 1 };
  }

  const similar = await findSimilarTags(
    tagSimilarityText(name, description),
    config.TAG_SIMILARITY_TOP_K
  );
  const top = similar[0];
  if (!top || top.score < config.TAG_DEDUPE_AUTO_MAP_SCORE) return null;

  const tag =
    state.byId.get(top.id) ?? {
      id: top.id,
      name: top.name,
      slug: top.slug,
      description: top.description,
    };
  addCatalogTag(state, tag);
  return { tag, matchedBy: "similarity", score: top.score };
}

export async function extractTagsForChunk(
  chunkId: string
): Promise<ExtractTagsForChunkResult | null> {
  const chunk = await getChunkById(chunkId);
  if (!chunk) return null;

  const [catalog, extracted] = await Promise.all([
    listTags(),
    extractTagSuggestions({
      chunkId: chunk.id,
      text: chunk.pageContent,
      source: chunk.metadata.source,
    }),
  ]);
  const resolved = await resolveTagSuggestions({
    chunkId: chunk.id,
    proposedTags: extracted.proposedTags,
    catalog,
    model: extracted.model,
  });

  const alreadyAppliedIds = new Set(chunk.metadata.tagIds);
  const existingMatches: ExtractedExistingTagMatch[] = resolved.existingMatches.map(
    (match) => ({
      ...match,
      alreadyApplied: alreadyAppliedIds.has(match.tagId),
    })
  );

  logger.info(
    {
      chunkId: chunk.id,
      model: extracted.model,
      threshold: config.TAG_DEDUPE_AUTO_MAP_SCORE,
      topK: config.TAG_SIMILARITY_TOP_K,
      existingMatches: existingMatches.map((match) => ({
        tagId: match.tagId,
        slug: match.slug,
        score: match.score,
        matchedBy: match.matchedBy,
        alreadyApplied: match.alreadyApplied,
      })),
      newCandidates: resolved.newCandidates.map((candidate) => ({
        label: candidate.label,
        searchedTags: candidate.similarTags.map((tag) => ({
          tagId: tag.tagId,
          slug: tag.slug,
          score: tag.score,
        })),
      })),
    },
    "Chunk tag extraction completed"
  );

  return {
    chunk,
    existingMatches,
    newCandidates: resolved.newCandidates,
  };
}

export async function applyTagsToChunk(
  chunkId: string,
  input: ApplyTagsInput
): Promise<ApplyTagsResult | null> {
  const chunk = await getChunkById(chunkId);
  if (!chunk) return null;

  const requestedExistingTagIds = input.existingTagIds.map((id) => String(id).trim()).filter(Boolean);
  const newTagLabels = input.newTags.map((tag) =>
    typeof tag?.name === "string" ? tag.name.trim() : ""
  );

  try {
    const validatedExisting = await validateTagIds(requestedExistingTagIds);
    const existingTagIds = validatedExisting.map((id) => id.toHexString());

    let catalogState = buildCatalogState(await listTags());
    const createdTags: Tag[] = [];
    const mappedNewTags: MappedExistingTag[] = [];
    const newTagIds: string[] = [];

    for (const rawTag of input.newTags) {
      const name = typeof rawTag?.name === "string" ? rawTag.name.trim() : "";
      if (!name) throw new TagError("Tag name is required");
      const description =
        typeof rawTag?.description === "string" ? rawTag.description.trim() : "";

      let match = await findCatalogMatch(catalogState, name, description);
      if (!match) {
        try {
          const created = await createTag({ name, description });
          addCatalogTag(catalogState, toCatalogTag(created));
          createdTags.push(created);
          newTagIds.push(created._id);
          logger.debug(
            {
              chunkId: chunk.id,
              label: name,
              decision: "created",
              tagId: created._id,
              slug: created.slug,
            },
            "Tag created during apply"
          );
          continue;
        } catch (error) {
          if (!(error instanceof TagError) || error.status !== 409) throw error;

          logger.warn(
            { chunkId: chunk.id, label: name, err: error },
            "Tag creation conflicted; re-resolving against live catalog"
          );
          catalogState = buildCatalogState(await listTags());
          match = await findCatalogMatch(catalogState, name, description);
          if (!match) throw error;
        }
      }

      newTagIds.push(match.tag.id);
      mappedNewTags.push({
        inputName: name,
        tagId: match.tag.id,
        name: match.tag.name,
        matchedBy: match.matchedBy,
      });
      logger.debug(
        {
          chunkId: chunk.id,
          label: name,
          decision: match.matchedBy === "exact" ? "existing_exact" : "existing_similarity",
          matchedTagId: match.tag.id,
          matchedSlug: match.tag.slug,
          score: match.score,
          threshold: config.TAG_DEDUPE_AUTO_MAP_SCORE,
        },
        "New tag resolved to existing tag"
      );
    }

    const addedTagIds = [...new Set([...existingTagIds, ...newTagIds])];
    const finalTagIds = [...new Set([...chunk.metadata.tagIds, ...addedTagIds])];

    const updated = await updateChunk(chunk.id, {
      metadata: { tagIds: finalTagIds },
    });
    if (!updated) throw new TagError("Chunk not found", 404);

    logger.info(
      {
        chunkId: chunk.id,
        requestedExistingTagIds: existingTagIds,
        newTagLabels,
        threshold: config.TAG_DEDUPE_AUTO_MAP_SCORE,
        topK: config.TAG_SIMILARITY_TOP_K,
        createdTags: createdTags.map((tag) => ({
          tagId: tag._id,
          name: tag.name,
          slug: tag.slug,
        })),
        mappedNewTags,
        finalTagIds,
      },
      "Chunk tags applied"
    );

    return {
      chunk: updated,
      summary: {
        createdTags,
        mappedNewTags,
        addedTagIds,
      },
    };
  } catch (error) {
    logger.error(
      {
        err: error,
        chunkId: chunk.id,
        requestedExistingTagIds,
        newTagLabels,
      },
      "Failed to apply chunk tags"
    );
    throw error;
  }
}
