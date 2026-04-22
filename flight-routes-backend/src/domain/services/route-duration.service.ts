import { DurationSource } from "@prisma/client";
import { estimateBlockMinutes } from "../utils/geo";

type ResolveDurationInput = {
  durationMinutes: number | null;
  durationText: string | null;
  durationSource?: DurationSource | null;
  distanceKm: number | null;
  cruiseKmph: number;
  fixedMinutes: number;
  minBlockMinutes: number;
};

export type ResolvedDuration = {
  durationMinutes: number | null;
  durationText: string | null;
  durationSource: DurationSource;
  provenance: {
    status: DurationSource;
    source: "adapter" | "pipeline-estimate" | "none";
  };
};

export function resolveRouteDuration(input: ResolveDurationInput): ResolvedDuration {
  const providedMinutes = normalizeDurationMinutes(input.durationMinutes);
  const parsedMinutes = providedMinutes ?? parseDurationText(input.durationText);

  if (parsedMinutes) {
    const source =
      input.durationSource === DurationSource.estimated ? DurationSource.estimated : DurationSource.sourced;
    return {
      durationMinutes: parsedMinutes,
      durationText: normalizeDurationText(input.durationText, parsedMinutes),
      durationSource: source,
      provenance: {
        status: source,
        source: "adapter"
      }
    };
  }

  const distanceKm = normalizeDistance(input.distanceKm);
  if (distanceKm !== null) {
    const estimatedMinutes = estimateBlockMinutes(
      distanceKm,
      input.cruiseKmph,
      input.fixedMinutes,
      input.minBlockMinutes
    );
    return {
      durationMinutes: estimatedMinutes,
      durationText: minutesToDurationText(estimatedMinutes),
      durationSource: DurationSource.estimated,
      provenance: {
        status: DurationSource.estimated,
        source: "pipeline-estimate"
      }
    };
  }

  return {
    durationMinutes: null,
    durationText: null,
    durationSource: DurationSource.unknown,
    provenance: {
      status: DurationSource.unknown,
      source: "none"
    }
  };
}

function normalizeDurationMinutes(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : null;
}

function normalizeDistance(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) return null;
  return value > 0 ? value : null;
}

function normalizeDurationText(text: string | null, minutes: number): string {
  const trimmed = text?.trim();
  if (trimmed) {
    return trimmed;
  }
  return minutesToDurationText(minutes) ?? `${minutes}m`;
}

function parseDurationText(value: string | null): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (!text) return null;

  const hoursMinutesMatch = text.match(/^(\d{1,2})\s*h(?:ours?)?\s*(\d{1,2})?\s*m?(?:in(?:ute)?s?)?$/);
  if (hoursMinutesMatch) {
    const hours = Number(hoursMinutesMatch[1] ?? "0");
    const minutes = Number(hoursMinutesMatch[2] ?? "0");
    return normalizeDurationMinutes(hours * 60 + minutes);
  }

  const hmShortMatch = text.match(/^(\d{1,2})h\s*(\d{1,2})m?$/);
  if (hmShortMatch) {
    const hours = Number(hmShortMatch[1] ?? "0");
    const minutes = Number(hmShortMatch[2] ?? "0");
    return normalizeDurationMinutes(hours * 60 + minutes);
  }

  const minutesMatch = text.match(/^(\d{1,4})\s*m(?:in(?:ute)?s?)?$/);
  if (minutesMatch) {
    return normalizeDurationMinutes(Number(minutesMatch[1]));
  }

  const colonMatch = text.match(/^(\d{1,2}):(\d{2})$/);
  if (colonMatch) {
    const hours = Number(colonMatch[1] ?? "0");
    const minutes = Number(colonMatch[2] ?? "0");
    return normalizeDurationMinutes(hours * 60 + minutes);
  }

  return null;
}

export function minutesToDurationText(minutes?: number | null): string | null {
  if (!minutes || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (hours === 0) return `${remaining}m`;
  return `${hours}h ${remaining}m`;
}
