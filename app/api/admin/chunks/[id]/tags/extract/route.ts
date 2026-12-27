import { NextRequest, NextResponse } from "next/server";

import {
  TagExtractionError,
  extractTagsForChunk,
} from "@/backend/features/tag-extraction";
import { TagError } from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown) {
  if (error instanceof TagExtractionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("Failed to extract chunk tags:", error);
  return NextResponse.json({ error: "Failed to extract tags" }, { status: 500 });
}

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  try {
    const result = await extractTagsForChunk(id);
    if (!result) {
      return NextResponse.json({ error: "Chunk not found" }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return fail(error);
  }
}
