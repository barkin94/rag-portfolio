import { ObjectId } from "mongodb";

import mongodbClient from "../shared/mongodb/client";
import config from "../shared/config";
import type { TagDoc } from "../shared/mongodb/tag-repo";
import { backfillTagEmbeddings, DEFAULT_TAG_SEEDS, ensureTagIndexes } from "../shared/mongodb/tag-repo";

const db = mongodbClient.db(config.MONGODB_DBNAME);
const tagsColl = db.collection<TagDoc>("tags");
const embeddingsColl = db.collection("embeddings");

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

async function seedDefaultTags(): Promise<{ seeded: number; existing: number }> {
  const now = new Date();
  let seeded = 0;
  let existing = 0;

  for (const seed of DEFAULT_TAG_SEEDS) {
    const current = await tagsColl.findOne({ slug: seed.slug });
    if (current) {
      existing++;
      continue;
    }

    try {
      await tagsColl.insertOne({
        _id: new ObjectId(),
        slug: seed.slug,
        name: seed.name,
        description: seed.description,
        createdAt: now,
        updatedAt: now,
      });
      seeded++;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        existing++;
        console.warn(`Warning: could not seed tag "${seed.slug}" because a conflicting name or slug already exists`);
        continue;
      }
      throw error;
    }
  }

  return { seeded, existing };
}

async function migrateChunks(): Promise<{
  migrated: number;
  skipped: number;
  createdTags: number;
}> {
  const allTags = await tagsColl.find({}, { projection: { _id: 1, slug: 1 } }).toArray();
  const tagIdBySlug = new Map(allTags.map((tag) => [tag.slug, tag._id]));
  let createdTags = 0;

  const chunks = await embeddingsColl
    .find({ tags: { $exists: true } }, { projection: { tags: 1, tagIds: 1 } })
    .toArray();

  const ops: Array<{
    updateOne: {
      filter: { _id: ObjectId };
      update: { $unset: { tags: "" }; $set?: { tagIds: ObjectId[] } };
    };
  }> = [];
  let skipped = 0;

  for (const chunk of chunks) {
    const legacyTags = Array.isArray(chunk.tags)
      ? chunk.tags.filter((tag: unknown): tag is string => typeof tag === "string" && tag.trim().length > 0)
      : [];

    if (legacyTags.length === 0 || (Array.isArray(chunk.tagIds) && chunk.tagIds.length > 0)) {
      skipped++;
      ops.push({
        updateOne: {
          filter: { _id: chunk._id as ObjectId },
          update: { $unset: { tags: "" } },
        },
      });
      continue;
    }

    const tagIds = new Set<ObjectId>();
    for (const rawTag of legacyTags) {
      const slug = rawTag.trim();
      let tagId = tagIdBySlug.get(slug);

      if (!tagId) {
        const existingBySlug = await tagsColl.findOne({ slug });
        if (existingBySlug) {
          tagId = existingBySlug._id;
        } else {
          const nameConflict = await tagsColl.findOne({ name: slug });
          const name = nameConflict ? `${slug} (migrated)` : slug;
          const now = new Date();
          const doc: TagDoc = {
            _id: new ObjectId(),
            slug,
            name,
            description: "Migrated from legacy tag",
            createdAt: now,
            updatedAt: now,
          };
          try {
            await tagsColl.insertOne(doc);
            tagId = doc._id;
            createdTags++;
            console.warn(`Warning: created tag for unknown legacy tag "${slug}"`);
          } catch (error) {
            if (!isDuplicateKeyError(error)) throw error;
            const retry = await tagsColl.findOne({ slug });
            if (!retry) throw error;
            tagId = retry._id;
          }
        }
        tagIdBySlug.set(slug, tagId);
      }

      tagIds.add(tagId);
    }

    ops.push({
      updateOne: {
        filter: { _id: chunk._id as ObjectId },
        update: { $set: { tagIds: [...tagIds] }, $unset: { tags: "" } },
      },
    });
  }

  if (ops.length > 0) {
    await embeddingsColl.bulkWrite(ops);
  }

  return { migrated: ops.length, skipped, createdTags };
}

async function dropLegacyTags(): Promise<void> {
  const result = await embeddingsColl.updateMany(
    { tags: { $exists: true } },
    { $unset: { tags: "" } }
  );
  const total = await embeddingsColl.countDocuments({});
  const withTagIds = await embeddingsColl.countDocuments({ tagIds: { $exists: true, $ne: [] } });
  const withoutTagIds = total - withTagIds;

  console.log(
    `Dropped legacy "tags" from ${result.modifiedCount} chunk(s). ` +
    `Chunks with tagIds: ${withTagIds}; without tagIds: ${withoutTagIds}.`
  );
}

async function main(): Promise<void> {
  const dropLegacy = process.argv.includes("--drop-legacy");

  if (dropLegacy) {
    await dropLegacyTags();
    return;
  }

  await ensureTagIndexes();
  const seedResult = await seedDefaultTags();
  console.log(`Seed tags: ${seedResult.seeded} created, ${seedResult.existing} already existed.`);

  const migrationResult = await migrateChunks();
  console.log(
    `Chunks migrated: ${migrationResult.migrated}; skipped: ${migrationResult.skipped}; ` +
    `unknown legacy tags created: ${migrationResult.createdTags}.`
  );

  console.log(`Tag embeddings: ${await backfillTagEmbeddings()} created.`);
}

main()
  .catch((error) => {
    console.error("Tag migration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongodbClient.close();
  });
