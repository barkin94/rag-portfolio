import { NextRequest, NextResponse } from "next/server";

import {
  TagError,
  createTag,
  getChunkCountsByTagId,
  listTags,
} from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown, action: string) {
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`Failed to ${action}:`, error);
  return NextResponse.json({ error: `Failed to ${action}` }, { status: 500 });
}

export async function GET() {
  try {
    const [tags, counts] = await Promise.all([listTags(), getChunkCountsByTagId()]);
    return NextResponse.json({
      tags: tags.map((tag) => ({ ...tag, chunkCount: counts.get(tag._id) ?? 0 })),
    });
  } catch (error) {
    return fail(error, "list tags");
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name : "";
    if (!name.trim()) {
      return NextResponse.json({ error: "Missing required field: name" }, { status: 400 });
    }
    const tag = await createTag({
      name,
      description: typeof body?.description === "string" ? body.description : "",
    });
    return NextResponse.json(tag, { status: 201 });
  } catch (error) {
    return fail(error, "create tag");
  }
}
