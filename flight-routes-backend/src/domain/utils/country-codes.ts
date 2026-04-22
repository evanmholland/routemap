const aliases: Record<string, string> = {
  usa: "US",
  "united states": "US",
  "united states of america": "US",
  uk: "GB",
  "united kingdom": "GB"
};

let nameToCodeMap: Map<string, string> | null = null;

export function resolveCountryCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.length === 2) {
    return trimmed.toUpperCase();
  }

  const map = getCountryNameToCodeMap();
  return map.get(normalizeCountryName(trimmed)) ?? aliases[normalizeCountryName(trimmed)] ?? null;
}

function getCountryNameToCodeMap(): Map<string, string> {
  if (nameToCodeMap) return nameToCodeMap;

  const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
  const map = new Map<string, string>();

  for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
      const code = String.fromCharCode(first, second);
      const name = displayNames.of(code);
      if (!name || name.toUpperCase() === code) continue;
      map.set(normalizeCountryName(name), code);
    }
  }

  for (const [name, code] of Object.entries(aliases)) {
    map.set(normalizeCountryName(name), code);
  }

  nameToCodeMap = map;
  return map;
}

function normalizeCountryName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
}
