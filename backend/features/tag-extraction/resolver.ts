import config from "@/backend/shared/config";
import logger from "@/backend/shared/logger";
import type { Tag } from "@/backend/shared/types";
import { findSimilarTags } from "@/backend/shared/mongodb/tag-repo";
import { normalizeTagLabel, tagSimilarityText } from "./normalize";
import type { ProposedTag } from "./extractor";

export type ResolvedExistingMatch = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
  matchedBy: "exact" | "similarity";
};

export type ClosestExistingTag = {
  tagId: string;
  name: string;
  slug: string;
  description: string;
  score: number;
};

export type NewTagCandidate = {
  label: string;
  description: string;
  reason: string;
  closestExistingTag: ClosestExistingTag | null;
  similarTags: ClosestExistingTag[];
};

export type ResolveTagSuggestionsInput = {
  chunkId?: string;
  proposedTags: ProposedTag[];
  catalog: Tag[];
  model: string;
};

export type ResolveTagSuggestionsResult = {
  existingMatches: ResolvedExistingMatch[];
  newCandidates: NewTagCandidate[];
};

export async function resolveTagSuggestions(
  input: ResolveTagSuggestionsInput
): Promise<ResolveTagSuggestionsResult> {
  const threshold = config.TAG_DEDUPE_AUTO_MAP_SCORE;
  const topK = config.TAG_SIMILARITY_TOP_K;

  const byNormalizedLabel = new Map<string, Tag>();
  for (const tag of input.catalog) {
    for (const value of [tag.name, tag.slug]) {
      const key = normalizeTagLabel(value);
      if (key && !byNormalizedLabel.has(key)) {
        byNormalizedLabel.set(key, tag);
      }
    }
  }

  const existingMatches = new Map<string, ResolvedExistingMatch>();
  const addExistingMatch = (match: ResolvedExistingMatch) => {
    const current = existingMatches.get(match.tagId);
    if (!current || match.score > current.score) {
      existingMatches.set(match.tagId, match);
    }
  };

  const newCandidates: NewTagCandidate[] = [];
  const seenCandidateLabels = new Set<string>();

  for (const proposal of input.proposedTags) {
    const label = proposal.label.trim();
    const key = normalizeTagLabel(label);
    if (!label || !key) continue;

    const exact = byNormalizedLabel.get(key);
    if (exact) {
      addExistingMatch({
        tagId: exact._id,
        name: exact.name,
        slug: exact.slug,
        description: exact.description,
        score: 1,
        matchedBy: "exact",
      });
      logger.debug(
        {
          chunkId: input.chunkId,
          model: input.model,
          label,
          decision: "existing_exact",
          matchedTagId: exact._id,
          matchedSlug: exact.slug,
          score: 1,
          threshold,
        },
        "Tag suggestion resolved"
      );
      continue;
    }

    const similar = await findSimilarTags(
      tagSimilarityText(label, proposal.description),
      topK
    );
    const similarTags: ClosestExistingTag[] = similar.map((tag) => ({
      tagId: tag.id,
      name: tag.name,
      slug: tag.slug,
      description: tag.description,
      score: tag.score,
    }));
    const top = similarTags[0] ?? null;

    if (top && top.score >= threshold) {
      addExistingMatch({
        tagId: top.tagId,
        name: top.name,
        slug: top.slug,
        description: top.description,
        score: top.score,
        matchedBy: "similarity",
      });
      logger.debug(
        {
          chunkId: input.chunkId,
          model: input.model,
          label,
          decision: "existing_similarity",
          matchedTagId: top.tagId,
          matchedSlug: top.slug,
          score: top.score,
          threshold,
        },
        "Tag suggestion resolved"
      );
      continue;
    }

    if (seenCandidateLabels.has(key)) continue;
    seenCandidateLabels.add(key);

    newCandidates.push({
      label,
      description: proposal.description,
      reason: proposal.reason,
      closestExistingTag: top,
      similarTags,
    });
    logger.debug(
      {
        chunkId: input.chunkId,
        model: input.model,
        label,
        decision: "new_candidate",
        closestTagId: top?.tagId ?? null,
        closestSlug: top?.slug ?? null,
        score: top?.score ?? null,
        searchedTags: similarTags.map((tag) => ({
          tagId: tag.tagId,
          slug: tag.slug,
          score: tag.score,
        })),
        threshold,
      },
      "Tag suggestion resolved"
    );
  }

  return {
    existingMatches: [...existingMatches.values()].sort((a, b) => b.score - a.score),
    newCandidates,
  };
}
