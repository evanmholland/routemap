import { DurationSource, Prisma, RouteType, ScopeType } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { env } from "../../config/env";
import { NormalizedRoute } from "../types/import";
import { haversineDistanceKm } from "../utils/geo";
import { stateCodeFromInput } from "../utils/us-states";
import { resolveRouteDuration } from "./route-duration.service";

type ResolvedAirport = {
  id: string;
  iata: string | null;
  icao: string | null;
  stateOrRegion: string | null;
  countryCode: string;
  latitude: number;
  longitude: number;
};

export class RouteUpsertService {
  private readonly airportCache = new Map<string, ResolvedAirport | null>();
  private readonly airlineCache = new Map<string, { id: string } | null>();

  async upsert(
    route: NormalizedRoute,
    scope: { scopeType: ScopeType; scopeValue: string }
  ): Promise<{ action: "inserted" | "updated" | "skipped"; routeId?: string }> {
    const originAirport = await this.resolveAirport(route.originCode, route.originCodeType);
    const destinationAirport = await this.resolveAirport(route.destinationCode, route.destinationCodeType);

    if (!originAirport || !destinationAirport) {
      return { action: "skipped" };
    }

    if (!isRouteInScope(scope.scopeType, scope.scopeValue, originAirport, destinationAirport)) {
      return { action: "skipped" };
    }

    const airline = await this.resolveAirline(route.airlineCode, route.airlineCodeType);
    const routeType = route.routeType ?? RouteType.unknown;
    const dedupeKey = buildRouteDedupeKey({
      originAirportId: originAirport.id,
      destinationAirportId: destinationAirport.id,
      airlineId: airline?.id ?? null,
      airlineCode: route.airlineCode,
      airlineCodeType: route.airlineCodeType,
      routeType
    });

    const computedDistance =
      route.distanceKm ??
      haversineDistanceKm(
        originAirport.latitude,
        originAirport.longitude,
        destinationAirport.latitude,
        destinationAirport.longitude
      );

    const resolvedDuration = resolveRouteDuration({
      durationMinutes: route.durationMinutes,
      durationText: route.durationText,
      durationSource: route.durationSource,
      distanceKm: computedDistance,
      cruiseKmph: env.DEFAULT_ROUTE_CRUISE_KMPH,
      fixedMinutes: env.DEFAULT_ROUTE_FIXED_MINUTES,
      minBlockMinutes: env.DEFAULT_ROUTE_MIN_BLOCK_MINUTES
    });

    const durationMinutes = resolvedDuration.durationMinutes;
    const durationSource = resolvedDuration.durationSource;
    const durationText = resolvedDuration.durationText;
    const sourceMetadata = {
      ...route.sourceMetadata,
      ...(route.distanceKm ? {} : { computedDistanceKm: computedDistance }),
      durationProvenance: resolvedDuration.provenance
    };

    const createData: Prisma.RouteUncheckedCreateInput = {
      originAirportId: originAirport.id,
      destinationAirportId: destinationAirport.id,
      airlineId: airline?.id ?? null,
      dedupeKey,
      durationMinutes: durationMinutes ?? null,
      durationText,
      durationSource,
      distanceKm: computedDistance,
      routeType,
      isActive: route.isActive,
      sourceMetadata: sourceMetadata as Prisma.InputJsonValue,
      lastSeenAt: new Date()
    };

    const existing = await prisma.route.findUnique({ where: { dedupeKey } });

    if (!existing) {
      const created = await prisma.route.create({ data: createData });
      return { action: "inserted", routeId: created.id };
    }

    const updateData: Prisma.RouteUncheckedUpdateInput = {
      durationMinutes: createData.durationMinutes,
      durationText: createData.durationText,
      durationSource: createData.durationSource,
      distanceKm: createData.distanceKm,
      isActive: createData.isActive,
      sourceMetadata: createData.sourceMetadata,
      lastSeenAt: new Date()
    };

    if (!hasRouteChanges(existing, updateData)) {
      await prisma.route.update({ where: { id: existing.id }, data: { lastSeenAt: new Date() } });
      return { action: "skipped", routeId: existing.id };
    }

    const updated = await prisma.route.update({ where: { id: existing.id }, data: updateData });
    return { action: "updated", routeId: updated.id };
  }

  private async resolveAirport(
    code: string,
    codeType: "IATA" | "ICAO"
  ): Promise<ResolvedAirport | null> {
    const primaryKey = `${codeType}:${code}`;
    if (this.airportCache.has(primaryKey)) {
      return this.airportCache.get(primaryKey) ?? null;
    }

    const primaryQuery =
      codeType === "IATA"
        ? prisma.airport.findUnique({
            where: { iata: code },
            select: {
              id: true,
              iata: true,
              icao: true,
              stateOrRegion: true,
              countryCode: true,
              latitude: true,
              longitude: true
            }
          })
        : prisma.airport.findUnique({
            where: { icao: code },
            select: {
              id: true,
              iata: true,
              icao: true,
              stateOrRegion: true,
              countryCode: true,
              latitude: true,
              longitude: true
            }
          });

    let airport = await primaryQuery;

    if (!airport) {
      airport =
        codeType === "IATA"
          ? await prisma.airport.findUnique({
              where: { icao: code },
              select: {
                id: true,
                iata: true,
                icao: true,
                stateOrRegion: true,
                countryCode: true,
                latitude: true,
                longitude: true
              }
            })
          : await prisma.airport.findUnique({
              where: { iata: code },
              select: {
                id: true,
                iata: true,
                icao: true,
                stateOrRegion: true,
                countryCode: true,
                latitude: true,
                longitude: true
              }
            });
    }

    this.airportCache.set(primaryKey, airport);
    return airport;
  }

  private async resolveAirline(code: string | null, codeType: "IATA" | "ICAO" | null) {
    if (!code || !codeType) return null;
    const key = `${codeType}:${code}`;
    if (this.airlineCache.has(key)) {
      return this.airlineCache.get(key) ?? null;
    }

    const airline =
      codeType === "IATA"
        ? await prisma.airline.findUnique({ where: { iata: code }, select: { id: true } })
        : await prisma.airline.findUnique({ where: { icao: code }, select: { id: true } });

    this.airlineCache.set(key, airline);
    return airline;
  }
}

function hasRouteChanges(
  existing: {
    durationMinutes: number | null;
    durationText: string | null;
    durationSource: DurationSource;
    distanceKm: number | null;
    isActive: boolean;
  },
  next: Prisma.RouteUncheckedUpdateInput
): boolean {
  return (
    existing.durationMinutes !== (next.durationMinutes as number | null) ||
    existing.durationText !== (next.durationText as string | null) ||
    existing.durationSource !== (next.durationSource as DurationSource) ||
    existing.distanceKm !== (next.distanceKm as number | null) ||
    existing.isActive !== (next.isActive as boolean)
  );
}

function buildRouteDedupeKey(input: {
  originAirportId: string;
  destinationAirportId: string;
  airlineId: string | null;
  airlineCode: string | null;
  airlineCodeType: "IATA" | "ICAO" | null;
  routeType: RouteType;
}): string {
  const airlineBucket = resolveAirlineBucket(input.airlineId, input.airlineCode, input.airlineCodeType);
  return [input.originAirportId, input.destinationAirportId, airlineBucket, input.routeType].join("|");
}

function resolveAirlineBucket(
  airlineId: string | null,
  airlineCode: string | null,
  airlineCodeType: "IATA" | "ICAO" | null
): string {
  if (airlineId) {
    return `airline:${sanitizeDedupePart(airlineId)}`;
  }

  if (airlineCode && airlineCodeType) {
    return `unresolved:${airlineCodeType}:${sanitizeDedupePart(airlineCode.toUpperCase())}`;
  }

  return "airline:none";
}

function sanitizeDedupePart(value: string): string {
  return value.trim().replace(/\|/g, "_");
}

function isRouteInScope(
  scopeType: ScopeType,
  scopeValue: string,
  origin: { countryCode: string; stateOrRegion: string | null; iata: string | null; icao: string | null },
  destination: { countryCode: string; stateOrRegion: string | null; iata: string | null; icao: string | null }
): boolean {
  const value = scopeValue.trim();

  switch (scopeType) {
    case ScopeType.nationwide:
      return origin.countryCode === "US";
    case ScopeType.country:
      return origin.countryCode === value.toUpperCase();
    case ScopeType.state: {
      const stateCode = stateCodeFromInput(value);
      return origin.countryCode === "US" && Boolean(stateCode && origin.stateOrRegion?.toUpperCase() === stateCode);
    }
    case ScopeType.airport: {
      const code = value.toUpperCase();
      return (
        origin.iata === code ||
        origin.icao === code ||
        destination.iata === code ||
        destination.icao === code
      );
    }
    case ScopeType.major_international:
      return true;
    case ScopeType.refresh:
      if (value.toLowerCase() === "us") {
        return origin.countryCode === "US";
      }
      if (value.length === 2) {
        return origin.countryCode === value.toUpperCase();
      }
      return true;
    case ScopeType.airport_set:
      return true;
    case ScopeType.region:
      return true;
    default:
      return true;
  }
}
