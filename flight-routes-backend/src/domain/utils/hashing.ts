import { createHash } from "crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
}

export function provenanceKey(parts: {
  entityType: string;
  entityId: string;
  sourceName: string;
  rawExternalId?: string | null;
  sourceKey?: string | null;
}): string {
  return [
    parts.entityType,
    parts.entityId,
    parts.sourceName,
    parts.rawExternalId ?? "",
    parts.sourceKey ?? ""
  ].join("|");
}
