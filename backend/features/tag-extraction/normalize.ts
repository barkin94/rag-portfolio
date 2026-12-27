export function normalizeTagLabel(label: string): string {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function tagSimilarityText(name: string, description?: string): string {
  return [name.trim(), description?.trim()].filter(Boolean).join("\n");
}
