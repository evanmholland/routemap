import { ScopeType } from "@prisma/client";
import { ImportScope, NormalizedAirline, NormalizedAirport, NormalizedRoute } from "../types/import";

export type AdapterScopeHint = {
  scopeType: ScopeType;
  scopeValue: string;
};

export type AdapterFetchContext = {
  scope: ImportScope;
};

export interface SourceAdapter<TRawAirport = unknown, TRawAirline = unknown, TRawRoute = unknown> {
  getSourceName(): string;
  getSourceBaseUrl(): string;
  fetchAirports?(context: AdapterFetchContext): Promise<TRawAirport[]>;
  normalizeAirport?(raw: TRawAirport): NormalizedAirport | null;
  fetchAirlines?(context: AdapterFetchContext): Promise<TRawAirline[]>;
  normalizeAirline?(raw: TRawAirline): NormalizedAirline | null;
  fetchRoutes?(context: AdapterFetchContext): Promise<TRawRoute[]>;
  normalizeRoute?(raw: TRawRoute): NormalizedRoute | null;
}

export interface RouteSourceAdapter<TRawRoute = unknown> extends SourceAdapter<unknown, unknown, TRawRoute> {
  fetchRoutes(context: AdapterFetchContext): Promise<TRawRoute[]>;
  normalizeRoute(raw: TRawRoute): NormalizedRoute | null;
}

export function isRouteSourceAdapter(adapter: SourceAdapter): adapter is RouteSourceAdapter {
  return typeof adapter.fetchRoutes === "function" && typeof adapter.normalizeRoute === "function";
}
