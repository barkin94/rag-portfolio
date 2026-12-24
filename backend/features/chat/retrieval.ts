import { tool } from 'langchain';
import { z } from 'zod';

import { findChunks } from '@/backend/shared/repositories/chunk';
import { findRelevantTagIdsByQuery } from '@/backend/shared/mongodb/tag-repo';
import logger from '@/backend/shared/logger';

export const getInfoTool = tool(
  async ({ query, expandingKeywords, k }) => {
    try {
      const searchQuery = `${query} ${expandingKeywords}`.trim();
      let tagIds: string[] = [];

      try {
        tagIds = (await findRelevantTagIdsByQuery(searchQuery)).map((id) => id.toHexString());
      } catch (error) {
        logger.warn({ error }, 'Tag selection failed; searching chunks unfiltered');
      }

      let results = await findChunks(searchQuery, { k: k ?? 6, tagIds });
      if (results.length === 0 && tagIds.length > 0) {
        results = await findChunks(searchQuery, { k: k ?? 6 });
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
      k: z.number().int().min(1).max(20).optional().describe(
        "Number of chunks to retrieve. Default 6. Use fewer (2-4) for simple factual questions. Use more (8-15) for complex/comparative/broad questions."
      ),
    })
  }
);
