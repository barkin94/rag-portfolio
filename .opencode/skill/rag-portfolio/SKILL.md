---
name: rag-portfolio
description: Architecture and entry points for the portfolio site and RAG AMA backend: chat pipeline, DB-backed chunks/tags, admin pages and auth, CV sync, embeddings, and resume rendering. Use when changing app pages/APIs, backend features, or config.
---

# RAG Portfolio

## Shape

- `app/` — Next.js App Router pages and APIs; `backend/features/{chat,admin,cv-sync,notifications}` — feature logic; `backend/shared/` — config, MongoDB repos, vector embeddings, queue utils; `common/` — shared UI, hooks, enums.
- Portfolio home renders resume data from MongoDB, synced from Google Drive via `cv-sync`. `/ama` is the RAG chat. `/admin` manages chunks, tags, threads, maintenance, and CV sync.
- Knowledge = chunks + tags in MongoDB (no chunk source files). Retrieval searches tags first, then finds chunks weighted by tag score.
- `backend/shared/config.ts` is the single env schema (Zod; invalid env exits the process). Add new vars there and to `.env`.

## Entry points

- Chat: `app/ama/_components/Chat/index.tsx` (useReducer + `common/hooks/useStreamingFetch.ts`) → `POST /api/prompt` → `backend/features/chat/service.ts` `streamChat` → `agent.ts` (LangChain, OpenAI-compatible `CHAT_AGENT_*`) → `getInfoTool` in `retrieval.ts`. Persistence: `middlewares/conversation-saver.ts`.
- Admin: auth gate and maintenance redirect live in `proxy.ts` (`/admin?token=ADMIN_PAGE_SECRET` sets JWT cookie). `app/admin/page.tsx` redirects to `/admin/chunks`; pages in `app/admin/{chunks,tags,threads}`, APIs in `app/api/admin/*`. Maintenance flag is stored in MongoDB (`config-repo.ts`).
- CV sync: `POST /api/admin/sync-cv` enqueues `app/api/queues/sync-cv` → `backend/features/cv-sync`.
- Embeddings: provider-agnostic `EMBEDDING_*` in `backend/shared/vector/embeddings.ts`; regenerate from admin UI or `POST /api/admin/{chunks,tags}/embeddings/regenerate`.
