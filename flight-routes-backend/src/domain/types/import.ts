import { DurationSource, RouteType, ScopeType, SourceEntityType } from "@prisma/client";

export type ImportScope = {
  scopeType: ScopeType;
  scopeValue: string;
};

export type NormalizedAirport = {
  iata: string | null;
  icao: string | null;
  faaLid: string | null;
  name: string;
  city: string | null;
  stateOrRegion: string | null;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string | null;
  airportType: string | null;
  isMajorInternational: boolean;
  isActive: boolean;
  sourceMetadata: Record<string, unknown>;
  sourceUpdatedAt: Date | null;
};

export type NormalizedAirline = {
  iata: string | null;
  icao: string | null;
  name: string;
  normalizedName: string;
  country: string | null;
  isActive: boolean;
  sourceMetadata: Record<string, unknown>;
};

export type NormalizedRoute = {
  originCode: string;
  destinationCode: string;
  originCodeType: "IATA" | "ICAO";
  destinationCodeType: "IATA" | "ICAO";
  airlineCode: string | null;
  airlineCodeType: "IATA" | "ICAO" | null;
  durationMinutes: number | null;
  durationText: string | null;
  durationSource: DurationSource;
  distanceKm: number | null;
  routeType: RouteType;
  isActive: boolean;
  sourceMetadata: Record<string, unknown>;
};

export type ProvenanceInput = {
  entityType: SourceEntityType;
  entityId: string;
  sourceName: string;
  sourceKey?: string | null;
  sourceUrl?: string | null;
  rawExternalId?: string | null;
  fetchedAt: Date;
  rawPayload?: unknown;
};

export type ImportStats = {
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
};

export type ImportTaskPayload = {
  scopeType: ScopeType;
  scopeValue: string;
  commandText?: string;
  includeMajorInternational?: boolean;
  adapterNames?: string[];
  refreshRoutesOnly?: boolean;
  skipRoutes?: boolean;
  airportCode?: string;
};
