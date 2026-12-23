# Dynamic DB-Backed Tags Implementation Plan

**Goal**: Remove the hardcoded `Topic` enum and duplicated tag strings from chunks. Store tags once in a `tags` collection, associate chunks via `tagIds`, expose tag CRUD in admin, and let the chat agent select tags from the live DB catalog.

**Out of scope**: Vector search over tags, LLM auto-tagging of chunk content, tag merge UI. The data model leaves room for tag embeddings later.

---

## Design Decisions

| Decision | Choice |
|----------|--------|
| Tag storage | `tags` collection: `{ _id: ObjectId, name, slug, description, createdAt, updatedAt }` |
| Tag identity | Immutable unique `slug` (seed values reuse current enum values: `general_info`, `contact`, ...); `name` is editable |
| Chunk association | Top-level `tagIds: ObjectId[]` on chunk docs, replacing `tags: string[]` |
| Chat selection | Agent picks tag slugs from a catalog injected into the system prompt per request; server resolves slugs -> `ObjectId`s |
| Retrieval filter | `findChunks` applies `preFilter: { tagIds: { $in: tagIds } }`; retries unfiltered if filtered result is empty |
| Tag deletion | Blocked with 409 if referenced; `?force=true` removes the ID from all chunks (`$pull`) then deletes the tag |
| Tag-only chunk update | Direct `$set` on `tagIds`/`source`; no re-embedding |
| CV sync | Seeded core tags referenced by immutable slug constants; resolve to IDs before deleting/re-inserting resume chunks |

### Seed tags (from current `TopicDefs`)

| slug | name | description |
|------|------|-------------|
| `general_info` | General Info | Location, summary, preferences |
| `contact` | Contact | Email, LinkedIn, GitHub |
| `work_experience` | Work Experience | Roles, companies, achievements |
| `skills` | Skills | Tech stack, languages, categories |
| `education` | Education | Degrees, certifications |
| `projects` | Projects | Portfolio, RAG details |
| `achievements` | Achievements | Metrics, awards |

---

## Phase 1: Schema, Tag Repository, Migration Script

### 1.1 Tag models and repository

Create `backend/shared/mongodb/tag-repo.ts`:

```ts
export type TagDoc = {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
};

export type Tag = {
  _id: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};
```

Functions:
- `ensureTagIndexes()`: create unique indexes on `slug` and `name`.
- `listTags(): Promise<Tag[]>`
- `getTagById(id: string): Promise<Tag | null>`
- `getTagBySlug(slug: string): Promise<Tag | null>`
- `resolveTagIdsBySlugs(slugs: string[]): Promise<Array<{ slug: string; id: ObjectId }>>`
- `validateTagIds(ids: string[]): Promise<ObjectId[]>` (throws or returns invalid IDs for API validation)
- `getTagIdMapBySlug(): Promise<Map<string, ObjectId>>` (used by CV sync)
- `createTag(input: { name: string; description: string }): Promise<Tag>`
  - Server generates immutable slug from name in snake_case; ensure uniqueness (append suffix if collision).
  - Reject duplicate name.
- `updateTag(id: string, input: { name?: string; description?: string }): Promise<Tag | null>`
  - Never changes `slug`.
- `deleteTag(id: string, options?: { force?: boolean }): Promise<{ deleted: boolean; usageCount: number; blocked?: boolean }>`
  - Count chunks with `tagIds: id`. If referenced and not `force`, return blocked.
  - If `force`, `$pull: { tagIds: id }` from all chunks, then delete tag doc.
- `countChunksByTagId(id: ObjectId): Promise<number>` (for delete check and optional UI counts)
- `getDefaultTagSeeds()` constant array matching table above (used by migration script only).

Update `backend/shared/mongodb/index.ts` to export tag repo.

### 1.2 Shared types cleanup

In `backend/shared/types.ts`:
- Remove `Topic`, `TopicDefs`, `TopicSchemaDescription`.
- Optionally add shared `TagSummary` / `TagCatalogEntry = { slug: string; name: string; description: string }` types if reused by chat and admin.

Update `backend/features/admin/types.ts`:
- Remove `Topic` re-export; re-export tag types if needed.

### 1.3 Migration script

Create `backend/scripts/migrate-tags.ts` (run with env loaded, e.g. `npx tsx backend/scripts/migrate-tags.ts`):

Default mode:
1. `ensureTagIndexes()`.
2. Upsert seed tags by `slug` (set missing `name`/`description`/timestamps; do not overwrite admin-renamed `name` on re-run).
3. Read all chunks (`embeddings` collection) with a `tags` array.
4. For each unique legacy tag string not present in `tags` collection: create a tag with that string as `slug`, same string as `name`, description `"Migrated from legacy tag"`, and log a warning.
5. For each chunk with legacy `tags`: map strings -> `ObjectId`s, dedupe, `$set: { tagIds }`. **Keep legacy `tags` field for now** (expand phase).
6. Log counts: tags seeded/created, chunks migrated/skipped, any unknown legacy values.

Cleanup mode (`--drop-legacy`, run after verification):
- `$unset: { tags: "" }` on all chunk documents.
- Log remaining chunk counts with/without `tagIds`.

Idempotent: re-running default mode skips chunks already carrying `tagIds` (or recomputes the same mapping safely).

### 1.4 Atlas index update (manual, expand phase)

Update the existing `embeddings_index` mapping in MongoDB Atlas **additively** (keep `tags` for old code during transition):

```json
{
  "tagIds": { "type": "objectId" },
  "tags": { "type": "token" }
}
```

Wait for the index to become active. Verify a `$vectorSearch` filter on `tagIds` with `$in` returns documents before switching code. If Atlas rejects `objectId` arrays in vector filters, fall back to storing `tagIds` as immutable slug strings (`token` field) without changing the rest of the plan. Remove `tags` mapping only in the cleanup phase.

---

## Phase 2: Chunk Repository and Admin

### 2.1 Chunk repository

`backend/shared/mongodb/chunk-repo.ts`:
- Change all inputs/outputs from `tags: Topic[]` to `tagIds`.
- `toResponse`:
  - Read `doc.tagIds` (ObjectIds), normalize to hex strings.
  - Resolve tag IDs to tag objects in one `tagsColl.find({ _id: { $in: ids } })` query (do a batched lookup for list endpoints, not per row).
  - Return:
    ```ts
    metadata: {
      tagIds: string[];
      tags: Tag[]; // resolved, ordered as stored
      source: string;
    }
    ```
- `getChunks` / `countChunks`:
  - `ChunkFilter.tagId?: string` (replace `topic`).
  - Convert valid ObjectId; query `{ tagIds: new ObjectId(tagId) }`.
- `createChunk`:
  - Input `metadata: { tagIds: string[]; source: string }`.
  - Validate all tag IDs exist; throw clear error for unknown IDs.
  - Build LangChain `Document` with metadata `{ tagIds: ObjectId[]; source }`. Remember LangChain spreads metadata to top-level fields on the stored doc.
- `updateChunk`:
  - Input `pageContent?: string; metadata?: { tagIds?: string[]; source?: string }`.
  - Validate tag IDs when provided.
  - **Tag/source-only update**: if `pageContent` is undefined, use `embeddingsColl.updateOne` with `$set` on only provided fields (`tagIds`, `source`, `updatedAt: new Date()`); do not call the embedding model or `vectorStore.addDocuments`.
  - **Content update**: keep existing re-embed/upsert path, preserving resolved `tagIds` and `source`, spread into top-level.
- Remove `getAllTopics`.
- `regenerateChunkEmbeddings`: no change (only touches `embedding`).
- `deleteChunk`: no change (tagIds irrelevant).

`backend/features/admin/chunk-types.ts`:
- `ChunkResponse.metadata`: `{ tagIds: string[]; tags: Tag[]; source: string }`.
- `ChunkCreateInput` / `ChunkUpdateInput`: `metadata.tagIds` instead of `tags`; allow tag arrays in update.
- `ChunkFilter`: `tagId?: string` instead of `topic`.

`backend/shared/repositories/chunk.ts`:
- `ChunkResult.metadata` includes `tagIds: string[]` / `tags`, `source`.
- `findChunks(query, { k, tagIds })`: `tagIds` as `ObjectId[]` or string IDs converted in repo; `preFilter: { tagIds: { $in: tagIds } }` when non-empty.

### 2.2 Admin tag service and APIs

Add `backend/features/admin/tag-types.ts` and `tag-service.ts` (thin wrappers like `chunk-service.ts`), export via `backend/features/admin/index.ts`:
- `listTags`, `createTag`, `updateTag`, `deleteTag` (with optional force), optionally include `chunkCount` per tag for UI.

New routes:
- `app/api/admin/tags/route.ts`
  - `GET`: list tags + usage counts.
  - `POST`: `{ name, description }` -> 201 created tag; 400 invalid, 409 duplicate.
- `app/api/admin/tags/[id]/route.ts`
  - `GET`: fetch one.
  - `PUT`: `{ name?, description? }` -> updated tag (slug untouched).
  - `DELETE`: delete if unused; if used return 409 `{ error, usageCount }`; `?force=true` pulls from chunks and deletes.

Update chunk routes:
- `app/api/admin/chunks/route.ts`:
  - `GET`: read `tagId` query param instead of `topic`.
  - `POST`: require `metadata.tagIds` non-empty array; pass through.
- `app/api/admin/chunks/[id]/route.ts`:
  - `PUT`: pass `metadata.tagIds` and `metadata.source` through; no `Topic` type imports.
- Remove `Topic` import from `app/api/admin/chunks/route.ts`.

### 2.3 Admin UI

New `app/admin/tags/page.tsx`:
- Table: Name, Slug, Description, Chunk count, Actions.
- Create/edit modal: name + description; show slug read-only on edit with note that it is immutable.
- Delete: confirm; if 409, show "used by N chunks" and require explicit force confirmation before retrying with `?force=true`.
- Match existing admin styling.

Update `app/admin/threads/_components/SideBar/index.tsx`:
- Add `Tags` nav item (`/admin/tags`); update `getActiveHref` for `/admin/tags`.

Update `app/admin/chunks/page.tsx`:
- Remove `Topic` / `TopicDefs` imports.
- Fetch `/api/admin/tags` on mount; store `tags: Tag[]`.
- Filter select: replace Topic with Tag, options from fetched tags, param `tagId`.
- Table chips: render resolved tag names from `chunk.metadata.tags`.
- Create/Edit modal: checkboxes keyed by tag `_id`; form state `tagIds: string[]`; submit `metadata.tagIds`; require at least one tag.
- Edit prefill uses `chunk.metadata.tagIds`.

---

## Phase 3: Chat Retrieval with Dynamic Tag Catalog

### 3.1 Per-request context

In `backend/features/chat/agent.ts`:
- Define context schema:
  ```ts
  export const agentContextSchema = z.object({
    tagCatalog: z.array(z.object({ slug: z.string(), name: z.string(), description: z.string() })).default([]),
  });
  ```
- Pass `contextSchema: agentContextSchema` to `createAgent`.
- Add tag-catalog middleware to `middleware` array (before/around model calls; order relative to summarization is fine).

Create `backend/features/chat/middlewares/tag-catalog.ts`:
- Use `dynamicSystemPromptMiddleware<AgentContext>` from `langchain`.
- Append a section to the system prompt on each model call only when `runtime.context.tagCatalog` is non-empty:
  ```
  Available retrieval tags (use slugs in get_info.tags; omit tags if unsure):
  - general_info: Location, summary, preferences
  ...
  ```
- No DB call in middleware; catalog comes from request context.

In `backend/features/chat/service.ts`:
- Before `agent.stream(...)`, fetch `listTags()` from DB and map to catalog entries.
- Pass `context: { tagCatalog }` in the stream config.
- Failure handling: if tag fetch fails, log and pass empty catalog (chat still works unfiltered).

### 3.2 Retrieval tool

`backend/features/chat/retrieval.ts`:
- Schema:
  - Rename `topics` -> `tags: z.array(z.string()).optional()` with description: tag slugs from the available retrieval tags list; omit/empty to search all chunks.
  - Keep `query`, `expandingKeywords`, `k`.
- Handler:
  1. Resolve slugs with `resolveTagIdsBySlugs(tags ?? [])`.
  2. Drop unresolved slugs; log `{ requestedTags, resolvedTagIds }`.
  3. Search with `findChunks(`${query} ${expandingKeywords}`, { k, tagIds })` when resolved IDs exist, else unfiltered.
  4. If tag filter returned zero results and tag IDs were used: retry unfiltered and log fallback.
  5. Return formatted chunks as today; if still empty return existing "No specific records found..." message.
- Remove `Topic` imports.

`agent.ts` system prompt:
- Adjust Retrieval Strategy to mention `tags` briefly: only set tags when confident; omit for broad/unsure questions; existing `k` guidance stays.

---

## Phase 4: CV Sync

`backend/features/cv-sync/document-builders.ts`:
- Remove `Topic` import.
- Change builder signatures to accept a tag ID resolver, e.g. `resolveTagId: (slug: string) => ObjectId`.
- Set metadata `tagIds` using seeded slugs:
  - summary: `general_info`
  - contact: `contact`
  - experience: `work_experience`, `achievements`
  - skills: `skills`
  - education: `education`
- Keep slugs as immutable references; names/descriptions exist only in DB.

`backend/features/cv-sync/service.ts`:
- In `updateVectorStore(parsed)`:
  1. Load `getTagIdMapBySlug()`.
  2. Create resolver that throws a clear error naming the missing slug if a required core tag does not exist in `tags`.
  3. Build all `Document[]` first (so missing-tag errors happen before deleting old resume chunks).
  4. Then delete existing resume chunks and `vectorStore.addDocuments(chunks)`.
- Verify pipeline fetches module correctly (`backend/features/cv-sync/index.ts` exports builders; update signatures as needed).

---

## Phase 5: Migration, Deployment, Verification

### 5.1 Deployment order (expand/contract)

1. Add `tagIds` mapping to Atlas index; keep `tags` mapping.
2. Run migration default mode: seed tags, populate chunk `tagIds` (keep legacy `tags`).
3. Deploy code changes.
4. Run verification checklist below.
5. Run `migrate-tags.ts --drop-legacy` to unset `tags` from chunks.
6. Remove `tags` field mapping from Atlas index.

### 5.2 Verification checklist

- [ ] `npx tsc --noEmit` / `npm run build` passes; no remaining `Topic`, `TopicDefs`, or `metadata.tags` string usage outside migration/tests.
- [ ] Migration report: 7 seed tags exist; every chunk has `tagIds`; no unknown legacy tags left unmapped.
- [ ] Atlas index: vector search with `{ tagIds: { $in: [...] } }` returns filtered chunks.
- [ ] Admin tags: create tag, rename tag -> chunks show new name with zero chunk writes, edit description.
- [ ] Admin delete: deleting a used tag returns 409; force delete removes ID from chunks and deletes tag.
- [ ] Admin chunks: list/filter by tag works; creating chunk with `tagIds` stores IDs; tag-only edit does not call embedding API; content edit re-embeds and preserves tags.
- [ ] Admin chunks response resolves tag objects; UI filter/table/form all use DB tags.
- [ ] Chat: new tag added in admin is visible to the agent on next message without restart.
- [ ] Chat: "What's your email?" selects `contact`; "What's your tech stack?" selects `skills` (check tool logs).
- [ ] Chat: invalid/hallucinated tag slug is dropped without error; unknown slug + valid slug still filters by valid one.
- [ ] Chat: tag filter returning zero results falls back to unfiltered search.
- [ ] CV sync: run sync; resume chunks carry correct `tagIds`; missing core tag fails sync before old resume chunks are deleted.
- [ ] Regenerate embeddings endpoint still works.

### 5.3 Rollback

- During expand phase, legacy `tags` strings remain on chunk docs and in the Atlas index, so reverting the code deployment restores old behavior; no re-embedding needed.
- If rollback after cleanup is needed, reconstruct legacy `tags` strings from `tagIds` by reading `tags` collection slugs (add a small `--restore-legacy` mode if desired) and re-add `tags` token mapping in Atlas.

---

## File Change Summary

| File | Change |
|------|--------|
| `backend/shared/mongodb/tag-repo.ts` | New: tags CRUD, slug resolution, usage counts, seed definitions |
| `backend/shared/mongodb/chunk-repo.ts` | `tagIds` storage/filtering, join tag objects, tag-only update without re-embed |
| `backend/shared/mongodb/index.ts` | Export tag repo |
| `backend/shared/types.ts` | Remove `Topic*`; add shared tag types |
| `backend/shared/repositories/chunk.ts` | `findChunks` accepts `tagIds`, filters `tagIds` |
| `backend/features/admin/tag-types.ts`, `tag-service.ts`, `index.ts` | New admin tag service/types |
| `backend/features/admin/chunk-types.ts` | `tagIds`/`tags` response and input types; `ChunkFilter.tagId` |
| `app/api/admin/tags/route.ts`, `[id]/route.ts` | New tag CRUD endpoints |
| `app/api/admin/chunks/route.ts`, `[id]/route.ts` | Use `tagId`/`tagIds`, drop `Topic` |
| `app/admin/tags/page.tsx` | New tag management UI |
| `app/admin/chunks/page.tsx` | DB tags for filter/table/form |
| `app/admin/threads/_components/SideBar/index.tsx` | Tags nav item |
| `backend/features/chat/middlewares/tag-catalog.ts` | New: inject live tag catalog into system prompt |
| `backend/features/chat/agent.ts` | Context schema + middleware + tag guidance |
| `backend/features/chat/service.ts` | Fetch tag catalog, pass request context |
| `backend/features/chat/retrieval.ts` | Accept slugs, resolve IDs, filter with fallback |
| `backend/features/cv-sync/document-builders.ts` | Resolve slugs -> tag IDs via callback |
| `backend/features/cv-sync/service.ts` | Load tag map, fail fast, build docs before delete |
| `backend/scripts/migrate-tags.ts` | New: seed, expand migration, `--drop-legacy` cleanup |
| Atlas `embeddings_index` | Add `tagIds` objectId mapping; remove `tags` after cleanup |
