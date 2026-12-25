import { NextResponse } from "next/server";

type RegenerateEmbeddingsResult = {
  updated: number;
  skipped: number;
};

export async function regenerateEmbeddingsResponse(
  regenerate: () => Promise<RegenerateEmbeddingsResult>
) {
  try {
    return NextResponse.json(await regenerate());
  } catch (error) {
    console.error("Failed to regenerate embeddings:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to regenerate embeddings" },
      { status: 500 }
    );
  }
}
