import { NextRequest, NextResponse } from "next/server";

import {
  SIMILAR_TAG_LIST_LIMIT,
  TagExtractionError,
  findSimilarTagPage,
} from "@/backend/features/tag-extraction";
import { TagError } from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown) {
  if (error instanceof TagExtractionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("Failed to load similar tags:", error);
  return NextResponse.json({ error: "Failed to load similar tags" }, { status: 500 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const text =
    typeof body === "object" && body !== null && typeof (body as { text?: unknown }).text === "string"
      ? (body as { text: string }).text.trim()
      : "";

  if (!text) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }

  const rawOffset =
    typeof body === "object" && body !== null ? (body as { offset?: unknown }).offset : undefined;
  const offset =
    typeof rawOffset === "number" && Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  const rawLimit =
    typeof body === "object" && body !== null ? (body as { limit?: unknown }).limit : undefined;
  const limit =
    typeof rawLimit === "number" && Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, 50)
      : SIMILAR_TAG_LIST_LIMIT;

  try {
    const result = await findSimilarTagPage(text, offset, limit);
    return NextResponse.json(result);
  } catch (error) {
    return fail(error);
  }
}
