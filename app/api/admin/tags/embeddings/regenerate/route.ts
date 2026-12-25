import { regenerateTagEmbeddings } from "@/backend/shared/mongodb/tag-repo";
import { regenerateEmbeddingsResponse } from "@/app/api/admin/_utils/regenerate-embeddings";

export async function POST() {
  return regenerateEmbeddingsResponse(regenerateTagEmbeddings);
}
