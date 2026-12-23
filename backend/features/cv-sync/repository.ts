import client from '@/backend/shared/mongodb/client';
import config from '@/backend/shared/config';
import logger from '@/backend/shared/logger';
import type { CvData, SyncStatusDoc } from './types';
import type { Filter } from 'mongodb';

const db = client.db(config.MONGODB_DBNAME);
const cvColl = db.collection<CvData>('cv_data');
const cvSyncStatusColl = db.collection<SyncStatusDoc>('cv_sync_status');

const CURRENT_ID_FILTER: Filter<CvData> = { _id: 'current' };

export async function upsertResume(
  data: Omit<CvData, '_id' | 'updatedAt'>
): Promise<void> {
  const now = new Date();
  const result = await cvColl.updateOne(
    CURRENT_ID_FILTER,
    { $set: { ...data, updatedAt: now } },
    { upsert: true },
  );
  logger.info(
    {
      matchedCount: result.matchedCount,
      modifiedCount: result.modifiedCount,
      upsertedCount: result.upsertedCount,
      updatedAt: now.toISOString(),
    },
    'CV resume upserted'
  );
}

export async function recordSyncStatus(
  status: 'success' | 'failed' | 'pending',
  details: string
): Promise<void> {
  await cvSyncStatusColl.updateOne(
    { _id: 'current' } as Filter<SyncStatusDoc>,
    { $set: { status, timestamp: new Date(), details } },
    { upsert: true },
  );
  logger.info({ status, details }, 'CV sync status recorded');
}

export async function getResume(): Promise<CvData | null> {
  const doc = await cvColl.findOne(CURRENT_ID_FILTER);
  logger.info(
    { found: doc !== null, updatedAt: doc?.updatedAt },
    'CV resume fetched'
  );
  return doc;
}
