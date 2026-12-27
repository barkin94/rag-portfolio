import { NextRequest, NextResponse } from "next/server";

import {
  TagExtractionError,
  extractTagsForText,
} from "@/backend/features/tag-extraction";
import { TagError } from "@/backend/shared/mongodb/tag-repo";

function fail(error: unknown) {
  if (error instanceof TagExtractionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof TagError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("Failed to suggest tags:", error);
  return NextResponse.json({ error: "Failed to suggest tags" }, { status: 500 });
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

  try {
    const result = await extractTagsForText(text);
    return NextResponse.json(result);
  } catch (error) {
    return fail(error);
  }
}
