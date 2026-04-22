import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { NormalizedAirport } from "../types/import";
import { haversineDistanceKm } from "../utils/geo";
import { airportFallbackFingerprint, normalizeAirportName, normalizeName } from "../utils/normalize";

export type UpsertAction = "inserted" | "updated" | "skipped";

type AirportUpsertResult = {
  action: UpsertAction;
  airportId: string;
};

const MAX_FALLBACK_DISTANCE_KM = 10;

export class AirportUpsertService {
  async upsert(input: NormalizedAirport): Promise<AirportUpsertResult> {
    const normalizedName = normalizeAirportName(input.name);
    const normalizedCity = input.city ? normalizeName(input.city) : null;
    const fingerprint = airportFallbackFingerprint({
      name: input.name,
      city: input.city,
      countryCode: input.countryCode,
      latitude: input.latitude,
      longitude: input.longitude
    });

    const data: Prisma.AirportUncheckedCreateInput = {
      iata: input.iata,
      icao: input.icao,
      faaLid: input.faaLid,
      name: input.name,
      normalizedName,
      city: input.city,
      normalizedCity,
      stateOrRegion: input.stateOrRegion,
      country: input.country,
      countryCode: input.countryCode,
      latitude: input.latitude,
      longitude: input.longitude,
      timezone: input.timezone,
      airportType: input.airportType,
      isMajorInternational: input.isMajorInternational,
      isActive: input.isActive,
      dedupeFingerprint: fingerprint,
      sourceMetadata: input.sourceMetadata as Prisma.InputJsonValue,
      sourceUpdatedAt: input.sourceUpdatedAt
    };

    const existing = await this.findExisting(input, normalizedName, normalizedCity);
    if (!existing) {
      const created = await prisma.airport.create({ data });
      return { action: "inserted", airportId: created.id };
    }

    const updateData: Prisma.AirportUncheckedUpdateInput = {
      iata: existing.iata ?? data.iata,
      icao: existing.icao ?? data.icao,
      faaLid: existing.faaLid ?? data.faaLid,
      name: data.name,
      normalizedName: data.normalizedName,
      city: data.city,
      normalizedCity: data.normalizedCity,
      stateOrRegion: data.stateOrRegion,
      country: data.country,
      countryCode: data.countryCode,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
      airportType: data.airportType,
      isMajorInternational: data.isMajorInternational,
      isActive: data.isActive,
      dedupeFingerprint: data.dedupeFingerprint,
      sourceMetadata: data.sourceMetadata,
      sourceUpdatedAt: data.sourceUpdatedAt
    };

    if (!hasAirportChanges(existing, updateData)) {
      return { action: "skipped", airportId: existing.id };
    }

    const updated = await prisma.airport.update({
      where: { id: existing.id },
      data: updateData
    });

    return { action: "updated", airportId: updated.id };
  }

  private async findExisting(input: NormalizedAirport, normalizedName: string, normalizedCity: string | null) {
    if (input.iata) {
      const byIata = await prisma.airport.findUnique({ where: { iata: input.iata } });
      if (byIata) return byIata;
    }

    if (input.icao) {
      const byIcao = await prisma.airport.findUnique({ where: { icao: input.icao } });
      if (byIcao) return byIcao;
    }

    if (input.faaLid) {
      const byFaa = await prisma.airport.findUnique({ where: { faaLid: input.faaLid } });
      if (byFaa) return byFaa;
    }

    const candidates = await prisma.airport.findMany({
      where: {
        normalizedName,
        normalizedCity,
        countryCode: input.countryCode,
        latitude: {
          gte: input.latitude - 0.2,
          lte: input.latitude + 0.2
        },
        longitude: {
          gte: input.longitude - 0.2,
          lte: input.longitude + 0.2
        }
      },
      take: 5
    });

    let winner = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const distance = haversineDistanceKm(
        input.latitude,
        input.longitude,
        candidate.latitude,
        candidate.longitude
      );

      if (distance < bestDistance && distance <= MAX_FALLBACK_DISTANCE_KM) {
        winner = candidate;
        bestDistance = distance;
      }
    }

    return winner;
  }
}

function hasAirportChanges(
  existing: {
    iata: string | null;
    icao: string | null;
    faaLid: string | null;
    name: string;
    normalizedName: string;
    city: string | null;
    normalizedCity: string | null;
    stateOrRegion: string | null;
    country: string;
    countryCode: string;
    latitude: number;
    longitude: number;
    timezone: string | null;
    airportType: string | null;
    isMajorInternational: boolean;
    isActive: boolean;
    dedupeFingerprint: string | null;
  },
  next: Prisma.AirportUncheckedUpdateInput
): boolean {
  return (
    existing.iata !== (next.iata as string | null) ||
    existing.icao !== (next.icao as string | null) ||
    existing.faaLid !== (next.faaLid as string | null) ||
    existing.name !== (next.name as string) ||
    existing.normalizedName !== (next.normalizedName as string) ||
    existing.city !== (next.city as string | null) ||
    existing.normalizedCity !== (next.normalizedCity as string | null) ||
    existing.stateOrRegion !== (next.stateOrRegion as string | null) ||
    existing.country !== (next.country as string) ||
    existing.countryCode !== (next.countryCode as string) ||
    existing.latitude !== (next.latitude as number) ||
    existing.longitude !== (next.longitude as number) ||
    existing.timezone !== (next.timezone as string | null) ||
    existing.airportType !== (next.airportType as string | null) ||
    existing.isMajorInternational !== (next.isMajorInternational as boolean) ||
    existing.isActive !== (next.isActive as boolean) ||
    existing.dedupeFingerprint !== (next.dedupeFingerprint as string | null)
  );
}
