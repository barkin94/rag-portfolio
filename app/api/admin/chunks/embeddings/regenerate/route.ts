import { NextResponse } from "next/server";

import * as adminService from "@/backend/features/admin";

export async function POST() {
  try {
    const result = await adminService.regenerateChunkEmbeddings();
    return NextResponse.json(result);
  } catch (error) {
    console.error("Failed to regenerate embeddings:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to regenerate embeddings" },
      { status: 500 }
    );
  }
}
