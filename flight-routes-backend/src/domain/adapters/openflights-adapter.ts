import { DurationSource, RouteType } from "@prisma/client";
import { SourceAdapter } from "./source-adapter";
import { fetchText, parseDelimitedRows } from "../utils/external-data";
import { normalizeAirlineName, normalizeCode } from "../utils/normalize";
import { NormalizedRoute } from "../types/import";

const ROUTES_URL = "https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat";
const AIRLINES_URL = "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat";

type RawRouteRow = {
  airlineCode: string;
  airlineId: string;
  sourceAirport: string;
  sourceAirportId: string;
  destinationAirport: string;
  destinationAirportId: string;
  codeshare: string;
  stops: string;
  equipment: string;
};

type RawAirlineRow = {
  id: string;
  name: string;
  alias: string;
  iata: string;
  icao: string;
  callsign: string;
  country: string;
  active: string;
};

function nullIfMissing(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "\\N" || trimmed === "-") {
    return null;
  }
  return trimmed;
}

export class OpenFlightsAdapter implements SourceAdapter<never, RawAirlineRow, RawRouteRow> {
  getSourceName(): string {
    return "openflights";
  }

  getSourceBaseUrl(): string {
    return "https://github.com/jpatokal/openflights/tree/master/data";
  }

  async fetchAirlines(): Promise<RawAirlineRow[]> {
    const content = await fetchText(AIRLINES_URL);
    const rows = parseDelimitedRows(content);

    return rows
      .filter((row) => row.length >= 8)
      .map((row) => ({
        id: row[0],
        name: row[1],
        alias: row[2],
        iata: row[3],
        icao: row[4],
        callsign: row[5],
        country: row[6],
        active: row[7]
      }));
  }

  normalizeAirline(raw: RawAirlineRow) {
    const name = nullIfMissing(raw.name) ?? nullIfMissing(raw.alias);
    if (!name) return null;

    const iata = normalizeCode(nullIfMissing(raw.iata), 3);
    const icao = normalizeCode(nullIfMissing(raw.icao), 4);
    const normalizedName = normalizeAirlineName(name);

    return {
      iata,
      icao,
      name,
      normalizedName,
      country: nullIfMissing(raw.country),
      isActive: raw.active.trim().toUpperCase() === "Y",
      sourceMetadata: {
        source: "openflights",
        sourceUrl: AIRLINES_URL,
        openFlightsId: raw.id,
        alias: nullIfMissing(raw.alias),
        callsign: nullIfMissing(raw.callsign),
        normalizedName
      }
    };
  }

  async fetchRoutes(): Promise<RawRouteRow[]> {
    const content = await fetchText(ROUTES_URL);
    const rows = parseDelimitedRows(content);

    return rows
      .filter((row) => row.length >= 9)
      .map((row) => ({
        airlineCode: row[0],
        airlineId: row[1],
        sourceAirport: row[2],
        sourceAirportId: row[3],
        destinationAirport: row[4],
        destinationAirportId: row[5],
        codeshare: row[6],
        stops: row[7],
        equipment: row[8]
      }));
  }

  normalizeRoute(raw: RawRouteRow): NormalizedRoute | null {
    const originCodeRaw = nullIfMissing(raw.sourceAirport);
    const destinationCodeRaw = nullIfMissing(raw.destinationAirport);
    if (!originCodeRaw || !destinationCodeRaw) return null;

    const originCode = normalizeCode(originCodeRaw);
    const destinationCode = normalizeCode(destinationCodeRaw);
    if (!originCode || !destinationCode) return null;

    const airlineCodeRaw = nullIfMissing(raw.airlineCode);
    const airlineCode = normalizeCode(airlineCodeRaw);
    const airlineCodeType: "IATA" | "ICAO" | null = airlineCode
      ? airlineCode.length === 2
        ? "IATA"
        : airlineCode.length === 3
          ? "ICAO"
          : null
      : null;

    const stops = Number(raw.stops);
    const routeType = Number.isFinite(stops) ? (stops === 0 ? RouteType.nonstop : RouteType.inferred) : RouteType.unknown;

    const normalizedRoute: NormalizedRoute = {
      originCode,
      destinationCode,
      originCodeType: originCode.length === 4 ? "ICAO" : "IATA",
      destinationCodeType: destinationCode.length === 4 ? "ICAO" : "IATA",
      airlineCode,
      airlineCodeType,
      durationMinutes: null,
      durationText: null,
      durationSource: DurationSource.unknown,
      distanceKm: null,
      routeType,
      isActive: true,
      sourceMetadata: {
        source: "openflights",
        sourceUrl: ROUTES_URL,
        sourceKey: [
          originCode,
          destinationCode,
          airlineCode ?? "none",
          airlineCodeType ?? "unknown"
        ].join(":"),
        airlineExternalId: nullIfMissing(raw.airlineId),
        originExternalId: nullIfMissing(raw.sourceAirportId),
        destinationExternalId: nullIfMissing(raw.destinationAirportId),
        codeshare: nullIfMissing(raw.codeshare),
        equipment: nullIfMissing(raw.equipment)
      }
    };

    return normalizedRoute;
  }
}
