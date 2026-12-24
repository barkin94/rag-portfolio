import { Document } from 'langchain';
import type { ObjectId } from 'mongodb';
import { FullResume } from './parser';
import type { CvData } from './types';

import { fetchResume } from './google-drive';
import { parseCvWithLlm } from './parser';
import * as cvRepo from './repository';
import { vectorStore } from '@/backend/shared/vector';
import { getTagIdMapBySlug } from '@/backend/shared/mongodb/tag-repo';
import { createSummaryChunk, createContactChunk, createExperienceChunks, createSkillsChunk, createEducationChunks } from './document-builders';
import logger from '@/backend/shared/logger';

export interface SyncResult {
  success: boolean;
  experienceCount: number;
  skillsCategories: number;
  error?: string;
}

async function updateVectorStore(parsed: FullResume): Promise<void> {
  const tagIdMap = await getTagIdMapBySlug();
  const resolveTagId = (slug: string): ObjectId => {
    const id = tagIdMap.get(slug);
    if (!id) {
      throw new Error(
        `Required tag "${slug}" is missing. Run the tag migration/seeding before syncing CV.`
      );
    }
    return id;
  };

  // Build all chunks first so missing core tags fail before old resume chunks are deleted.
  const chunks: Document[] = [
    createSummaryChunk(parsed.summary, resolveTagId),
    createContactChunk(parsed.contact, resolveTagId),
    ...createExperienceChunks(parsed.experience, resolveTagId),
    createSkillsChunk(parsed.skills, resolveTagId),
    ...createEducationChunks(parsed.education, resolveTagId),
  ];

  // Delete existing resume chunks first (clean slate)
  const { mongodbClient } = await import('@/backend/shared/vector/embeddings');
  const config = (await import('@/backend/shared/config')).default;
  const db = mongodbClient.db(config.MONGODB_DBNAME);
  const embeddingsColl = db.collection('embeddings');
  
  await embeddingsColl.deleteMany({ source: { $regex: '^resume ' } });
  logger.info('Deleted existing resume chunks from vector store');

  // Insert fresh chunks (no upsert needed after delete)
  await vectorStore.addDocuments(chunks);
  logger.info({ chunkCount: chunks.length }, 'Vector store updated with CV data');
}

export async function syncCv(): Promise<SyncResult> {
  try {
    logger.info('Starting CV sync from Google Docs');

    const rawText = await fetchResume();
    logger.info({ textLength: rawText.length }, 'Fetched Google Doc');

    const parsed = await parseCvWithLlm(rawText);
    logger.info(
      { expCount: parsed.experience.length, skillCats: Object.keys(parsed.skills.categories).length },
      'Parsed CV with LLM'
    );

    await Promise.all([
      cvRepo.upsertResume(parsed),
      updateVectorStore(parsed),
    ]);

    logger.info({ expCount: parsed.experience.length, skillCats: Object.keys(parsed.skills.categories).length }, 'CV sync completed successfully');

    return {
      success: true,
      experienceCount: parsed.experience.length,
      skillsCategories: Object.keys(parsed.skills.categories).length,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error({ err: error }, 'CV sync failed');

    return {
      success: false,
      experienceCount: 0,
      skillsCategories: 0,
      error: errorMessage,
    };
  }
}