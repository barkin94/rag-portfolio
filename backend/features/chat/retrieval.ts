import { tool } from 'langchain';
import { z } from 'zod';

import { findChunks } from '@/backend/shared/repositories/chunk';
import { findRelevantTagsByQuery } from '@/backend/shared/mongodb/tag-repo';
import config from '@/backend/shared/config';
import logger from '@/backend/shared/logger';

const TAG_WEIGHT_EPSILON = 0.01;
const TAG_WEIGHT_MIN = 0.05;

function toTagWeights(tags: Array<{ id: { toHexString(): string }; score: number }>) {
  if (tags.length === 0) return [];
  if (tags.length === 1) return [{ id: tags[0].id.toHexString(), weight: 1 }];

  const topScore = tags[0].score;
  const range = Math.max(
    topScore - config.TAG_SEARCH_MIN_SCORE + TAG_WEIGHT_EPSILON,
    TAG_WEIGHT_EPSILON
  );

  return tags.map((tag) => ({
    id: tag.id.toHexString(),
    weight: Math.min(
      1,
      Math.max(TAG_WEIGHT_MIN, 1 - (topScore - tag.score) / range)
    ),
  }));
}

export const getInfoTool = tool(
  async ({ query, expandingKeywords }) => {
    try {
      const searchQuery = `${query} ${expandingKeywords}`.trim();
      const k = config.RETRIEVAL_K;
      let selectedTags: Array<{ id: string; name: string; score: number; weight: number }> = [];
      let tagWeights: ReturnType<typeof toTagWeights> = [];

      try {
        const tags = await findRelevantTagsByQuery(searchQuery);
        tagWeights = toTagWeights(tags);
        const weightsById = new Map(tagWeights.map((tag) => [tag.id, tag.weight]));
        selectedTags = tags.map((tag) => {
          const id = tag.id.toHexString();
          return {
            id,
            name: tag.name,
            score: tag.score,
            weight: weightsById.get(id) ?? 0,
          };
        });
      } catch (error) {
        logger.warn({ error }, 'Tag selection failed; searching chunks unfiltered');
      }

      let results = await findChunks(searchQuery, { k, tagWeights });
      if (results.length === 0 && tagWeights.length > 0) {
        results = await findChunks(searchQuery, { k });
      }

      if (config.LOG_RETRIEVED_CHUNKS) {
        logger.info(
          {
            query: searchQuery,
            tags: selectedTags,
            chunks: results.map((chunk) => ({
              id: chunk._id,
              source: chunk.metadata.source,
              text: chunk.text,
            })),
          },
          'Tags and chunks retrieved for LLM'
        );
      }

      if (results.length === 0) {
        return "No specific records found for those topics. Try a broader search.";
      }

      return results.map(chunk => {
        const source = chunk.metadata.source ? `[Source: ${chunk.metadata.source}]` : "";
        return `${source}\n${chunk.text}`;
      }).join("\n\n---\n\n");

    } catch (error) {
      logger.error({ error, query }, "Error in getInfoTool");
      return "I encountered an error accessing my knowledge base.";
    }
  },
  {
    name: 'get_info',
    description: `
      Retrieves all facts regarding Barkin's professional life, including work history, tech stack, projects, and contact info.
      Use this whenever a question requires factual data about Barkin that is not in the current chat transcript.`,
    schema: z.object({
      query: z.string().describe("The semantic search string."),
      expandingKeywords: z.string().describe(
        "A space-separated list of synonyms, related keywords, or acronyms to improve search recall (e.g., 'React.js javascript frontend web-development UI')."
      ),
    })
  }
);
