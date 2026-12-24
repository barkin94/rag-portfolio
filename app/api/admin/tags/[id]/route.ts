import { NextRequest, NextResponse } from "next/server";

import {
  TagError,
  deleteTag,
  getTagById,
  updateTag,
} from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown, action: string) {
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`Failed to ${action}:`, error);
  return NextResponse.json({ error: `Failed to ${action}` }, { status: 500 });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const tag = await getTagById((await params).id);
    return tag
      ? NextResponse.json(tag)
      : NextResponse.json({ error: "Tag not found" }, { status: 404 });
  } catch (error) {
    return fail(error, "load tag");
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { name, description } = await request.json();
    if (
      (name !== undefined && typeof name !== "string") ||
      (description !== undefined && typeof description !== "string")
    ) {
      return NextResponse.json({ error: "Name and description must be strings" }, { status: 400 });
    }
    if (name === undefined && description === undefined) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }
    const tag = await updateTag((await params).id, { name, description });
    return tag
      ? NextResponse.json(tag)
      : NextResponse.json({ error: "Tag not found" }, { status: 404 });
  } catch (error) {
    return fail(error, "update tag");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { usageCount, deleted } = await deleteTag((await params).id);
    return deleted
      ? NextResponse.json({ success: true, usageCount })
      : NextResponse.json({ error: "Tag not found" }, { status: 404 });
  } catch (error) {
    return fail(error, "delete tag");
  }
}
