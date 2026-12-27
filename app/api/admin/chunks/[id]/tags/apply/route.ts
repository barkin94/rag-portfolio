import { NextRequest, NextResponse } from "next/server";

import { applyTagsToChunk } from "@/backend/features/tag-extraction";
import { TagError } from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown) {
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("Failed to apply chunk tags:", error);
  return NextResponse.json({ error: "Failed to apply tags" }, { status: 500 });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { existingTagIds = [], newTags = [] } = body as {
    existingTagIds?: unknown;
    newTags?: unknown;
  };

  if (!Array.isArray(existingTagIds) || !existingTagIds.every((value) => typeof value === "string")) {
    return NextResponse.json(
      { error: "existingTagIds must be an array of strings" },
      { status: 400 }
    );
  }

  if (
    !Array.isArray(newTags) ||
    !newTags.every(
      (tag) =>
        typeof tag === "object" &&
        tag !== null &&
        typeof (tag as { name?: unknown }).name === "string" &&
        ((tag as { description?: unknown }).description === undefined ||
          typeof (tag as { description?: unknown }).description === "string")
    )
  ) {
    return NextResponse.json(
      { error: "newTags must be an array of { name, description? } objects" },
      { status: 400 }
    );
  }

  try {
    const result = await applyTagsToChunk(id, {
      existingTagIds,
      newTags: (newTags as Array<{ name: string; description?: string }>).map((tag) => ({
        name: tag.name,
        description: tag.description,
      })),
    });
    if (!result) {
      return NextResponse.json({ error: "Chunk not found" }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return fail(error);
  }
}
