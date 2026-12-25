import * as adminService from "@/backend/features/admin";
import { regenerateEmbeddingsResponse } from "@/app/api/admin/_utils/regenerate-embeddings";

export async function POST() {
  return regenerateEmbeddingsResponse(() => adminService.regenerateChunkEmbeddings());
}
