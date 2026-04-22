import { ScopeType } from "@prisma/client";
import { SourceAdapter } from "./source-adapter";
import { parseCsv, fetchText } from "../utils/external-data";
import {
  normalizeAirportName,
  normalizeCode,
  normalizeName,
  parseCountryScope,
  toTitleCase
} from "../utils/normalize";
import { MAJOR_INTERNATIONAL_IATA } from "../utils/major-international";

type RawAirportRow = {
  id: string;
  ident: string;
  type: string;
  name: string;
  latitude_deg: string;
  longitude_deg: string;
  iso_country: string;
  iso_region: string;
  municipality: string;
  scheduled_service: string;
  gps_code: string;
  iata_code: string;
  local_code: string;
  home_link: string;
  wikipedia_link: string;
};

type RawCountryRow = {
  code: string;
  name: string;
};

const AIRPORTS_URL = "https://ourairports.com/data/airports.csv";
const COUNTRIES_URL = "https://ourairports.com/data/countries.csv";

export class OurAirportsAdapter implements SourceAdapter<RawAirportRow> {
  private countryNameToCode = new Map<string, string>();
  private countryCodeToName = new Map<string, string>();

  getSourceName(): string {
    return "ourairports";
  }

  getSourceBaseUrl(): string {
    return "https://ourairports.com/data/";
  }

  async fetchAirports(context: { scope: { scopeType: ScopeType; scopeValue: string } }): Promise<RawAirportRow[]> {
    await this.ensureCountryMap();
    const csv = await fetchText(AIRPORTS_URL);
    const rows = parseCsv<RawAirportRow>(csv);
    return rows.filter((row) => this.matchesScope(row, context.scope.scopeType, context.scope.scopeValue));
  }

  normalizeAirport(raw: RawAirportRow) {
    const countryCode = normalizeCode(raw.iso_country, 2);
    if (!countryCode) return null;

    const latitude = Number(raw.latitude_deg);
    const longitude = Number(raw.longitude_deg);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

    const iata = normalizeCode(raw.iata_code, 3);
    const icao = normalizeCode(raw.gps_code || raw.ident, 4);
    const faaLid = normalizeCode(raw.local_code, 5);

    return {
      iata,
      icao,
      faaLid,
      name: toTitleCase(raw.name.trim()),
      city: raw.municipality ? toTitleCase(raw.municipality.trim()) : null,
      stateOrRegion: raw.iso_region?.includes("-") ? raw.iso_region.split("-")[1] : raw.iso_region || null,
      country: this.countryCodeToName.get(countryCode) ?? countryCode,
      countryCode,
      latitude,
      longitude,
      timezone: null,
      airportType: normalizeName(raw.type),
      isMajorInternational:
        Boolean(iata && MAJOR_INTERNATIONAL_IATA.has(iata)) || raw.scheduled_service?.toLowerCase() === "yes",
      isActive: raw.type !== "closed",
      sourceMetadata: {
        source: "ourairports",
        sourceUrl: AIRPORTS_URL,
        rawId: raw.id,
        ident: raw.ident,
        wikipedia: raw.wikipedia_link || null,
        homeLink: raw.home_link || null
      },
      sourceUpdatedAt: null
    };
  }

  private async ensureCountryMap(): Promise<void> {
    if (this.countryNameToCode.size > 0) {
      return;
    }

    const csv = await fetchText(COUNTRIES_URL);
    const rows = parseCsv<RawCountryRow>(csv);

    for (const row of rows) {
      const code = normalizeCode(row.code, 2);
      if (!code) continue;
      this.countryNameToCode.set(code.toLowerCase(), code);
      this.countryNameToCode.set(row.name.trim().toLowerCase(), code);
      this.countryCodeToName.set(code, row.name.trim());
    }
  }

  private resolveCountryCode(value: string): string | null {
    const parsed = parseCountryScope(value);
    if (parsed.countryCode) {
      return parsed.countryCode;
    }

    return this.countryNameToCode.get(parsed.country.trim().toLowerCase()) ?? null;
  }

  private matchesScope(raw: RawAirportRow, scopeType: ScopeType, scopeValue: string): boolean {
    const countryCode = normalizeCode(raw.iso_country, 2);
    if (!countryCode) return false;

    switch (scopeType) {
      case "nationwide":
        return countryCode === "US";
      case "country": {
        const targetCountry = this.resolveCountryCode(scopeValue);
        return targetCountry ? countryCode === targetCountry : false;
      }
      case "state": {
        if (countryCode !== "US") return false;
        const state = scopeValue.trim().toUpperCase();
        return raw.iso_region?.toUpperCase() === `US-${state}` || raw.iso_region?.split("-")[1] === state;
      }
      case "major_international": {
        const iata = normalizeCode(raw.iata_code, 3);
        return Boolean(iata && MAJOR_INTERNATIONAL_IATA.has(iata));
      }
      case "airport": {
        const airportCode = scopeValue.trim().toUpperCase();
        const iata = normalizeCode(raw.iata_code, 3);
        const icao = normalizeCode(raw.gps_code || raw.ident, 4);
        return airportCode === iata || airportCode === icao;
      }
      default:
        return false;
    }
  }
}
