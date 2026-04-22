const AIRLINE_NOISE = /\b(airlines?|airways|air|co\.?|inc\.?|limited|ltd\.?)\b/g;
const MISSING_CODE = /^(\\N|-|N\/A|NA)$/i;

export function normalizeCode(value?: string | null, maxLen?: number): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw || MISSING_CODE.test(raw)) return null;
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!clean) return null;
  return maxLen ? clean.slice(0, maxLen) : clean;
}

export function normalizeName(value?: string | null): string {
  if (!value) return "";
  return value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function normalizeAirportName(value: string): string {
  return normalizeName(value)
    .replace(/\binternational\b/g, "intl")
    .replace(/\bairport\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeAirlineName(value: string): string {
  const normalized = normalizeName(value)
    .replace(AIRLINE_NOISE, "")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || normalizeName(value);
}

export function toTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1).toLowerCase()}`)
    .join(" ");
}

export function airportFallbackFingerprint(input: {
  name: string;
  city?: string | null;
  countryCode: string;
  latitude: number;
  longitude: number;
}): string {
  const lat = input.latitude.toFixed(2);
  const lon = input.longitude.toFixed(2);
  return [
    normalizeAirportName(input.name),
    normalizeName(input.city ?? ""),
    normalizeCode(input.countryCode, 2),
    lat,
    lon
  ].join("|");
}

export function parseCountryScope(scopeValue: string): { country: string; countryCode: string | null } {
  const trimmed = scopeValue.trim();
  if (trimmed.length === 2) {
    return { country: trimmed.toUpperCase(), countryCode: trimmed.toUpperCase() };
  }

  return { country: trimmed, countryCode: null };
}
