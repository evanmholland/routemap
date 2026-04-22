import { DurationSource, RouteType, ScopeType } from "@prisma/client";
import { SourceAdapter } from "./source-adapter";
import { normalizeCode } from "../utils/normalize";
import { NormalizedRoute } from "../types/import";
import { logger } from "../../lib/logger";

const WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php";
const MAX_DESTINATION_TITLES_PER_AIRPORT = 180;

type WikipediaSearchResponse = {
  query?: {
    search?: Array<{
      title: string;
    }>;
  };
};

type WikipediaSectionsResponse = {
  parse?: {
    sections?: Array<{
      index: string;
      line: string;
    }>;
  };
};

type WikipediaSectionHtmlResponse = {
  parse?: {
    text?: string;
  };
};

type WikipediaPagePropsResponse = {
  query?: {
    pages?: Array<{
      title?: string;
      missing?: boolean;
      pageprops?: {
        wikibase_item?: string;
      };
    }>;
  };
};

type WikidataEntityResponse = {
  entities?: Record<
    string,
    {
      claims?: Record<
        string,
        Array<{
          mainsnak?: {
            datavalue?: {
              value?: string;
            };
          };
        }>
      >;
    }
  >;
};

type WikidataEntity = NonNullable<WikidataEntityResponse["entities"]>[string];

type WikidataBatchEntitiesResponse = {
  entities?: Record<string, { claims?: WikidataEntity["claims"] }>;
};

type RawWikipediaRoute = {
  originCode: string;
  originCodeType: "IATA" | "ICAO";
  destinationCode: string;
  destinationCodeType: "IATA" | "ICAO";
  sourceAirportPageTitle: string;
  destinationAirportPageTitle: string;
  sourceSection: string;
};

function buildQueryUrl(baseUrl: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params);
  return `${baseUrl}?${query.toString()}`;
}

async function fetchJson<T>(url: string): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          "user-agent": "flight-routes-backend/1.0"
        }
      });

      if (res.ok) {
        return (await res.json()) as T;
      }

      if (res.status === 429 || res.status >= 500) {
        throw new Error(`Retryable fetch failure for ${url}: ${res.status} ${res.statusText}`);
      }

      throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`);
}

function decodeWikiTitle(rawHrefTitle: string): string {
  try {
    return decodeURIComponent(rawHrefTitle).replace(/_/g, " ").trim();
  } catch {
    return rawHrefTitle.replace(/_/g, " ").trim();
  }
}

function stripTags(input: string): string {
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelyAirportTitle(title: string): boolean {
  const lower = title.toLowerCase();
  if (lower.includes(":")) return false;
  if (lower.startsWith("list of ")) return false;

  return (
    lower.includes("airport") ||
    lower.includes("airfield") ||
    lower.includes("air base")
  );
}

function extractWikiLinks(htmlFragment: string): string[] {
  const links = new Set<string>();
  const regex = /href="\/wiki\/([^"#?]+)"/gi;
  for (const match of htmlFragment.matchAll(regex)) {
    const title = decodeWikiTitle(match[1]);
    if (!title) continue;
    links.add(title);
  }
  return [...links];
}

function extractClaimCode(entity: WikidataEntity | undefined, property: "P238" | "P239") {
  const claims = entity?.claims?.[property];
  if (!claims || claims.length === 0) return null;

  for (const claim of claims) {
    const value = claim.mainsnak?.datavalue?.value;
    if (typeof value !== "string") continue;
    const normalized = normalizeCode(value);
    if (normalized) return normalized;
  }

  return null;
}

function canonicalizeTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}

function chunk<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export class WikipediaRoutesAdapter implements SourceAdapter<never, never, RawWikipediaRoute> {
  private readonly titleToCodeCache = new Map<
    string,
    { code: string; codeType: "IATA" | "ICAO"; resolvedTitle: string } | null
  >();

  getSourceName(): string {
    return "wikipedia";
  }

  getSourceBaseUrl(): string {
    return "https://en.wikipedia.org/wiki/Main_Page";
  }

  async fetchRoutes(context: { scope: { scopeType: ScopeType; scopeValue: string } }): Promise<RawWikipediaRoute[]> {
    // Keep this adapter bounded: Wikipedia route enrichment is currently scoped to airport sync.
    if (context.scope.scopeType !== ScopeType.airport) {
      return [];
    }

    const originCode = normalizeCode(context.scope.scopeValue);
    if (!originCode) {
      return [];
    }

    const originCodeType: "IATA" | "ICAO" = originCode.length === 4 ? "ICAO" : "IATA";

    try {
      const sourceAirportPageTitle = await this.resolveAirportWikipediaTitle(originCode);
      if (!sourceAirportPageTitle) {
        return [];
      }

      const section = await this.resolveAirlinesDestinationsSection(sourceAirportPageTitle);
      if (!section) {
        return [];
      }

      const sectionHtml = await this.fetchSectionHtml(sourceAirportPageTitle, section.index);
      const destinationTitles = this.extractDestinationAirportTitles(sectionHtml).slice(
        0,
        MAX_DESTINATION_TITLES_PER_AIRPORT
      );
      if (destinationTitles.length === 0) {
        return [];
      }

      const resolvedDestinations = await this.resolveAirportCodesByWikipediaTitles(destinationTitles);
      const routes: RawWikipediaRoute[] = [];
      const dedupe = new Set<string>();

      for (const destinationTitle of destinationTitles) {
        const destination = resolvedDestinations.get(destinationTitle) ?? null;
        if (!destination) continue;
        if (destination.code === originCode) continue;

        const key = `${originCode}:${destination.code}:${originCodeType}:${destination.codeType}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        routes.push({
          originCode,
          originCodeType,
          destinationCode: destination.code,
          destinationCodeType: destination.codeType,
          sourceAirportPageTitle,
          destinationAirportPageTitle: destination.resolvedTitle,
          sourceSection: section.line
        });
      }

      return routes;
    } catch (error) {
      logger.warn({ error, scope: context.scope }, "Wikipedia route fetch failed; continuing without wikipedia routes");
      return [];
    }
  }

  private async resolveAirportCodesByWikipediaTitles(
    titles: string[]
  ): Promise<Map<string, { code: string; codeType: "IATA" | "ICAO"; resolvedTitle: string }>> {
    const result = new Map<string, { code: string; codeType: "IATA" | "ICAO"; resolvedTitle: string }>();
    const missingTitles: string[] = [];

    for (const title of titles) {
      if (this.titleToCodeCache.has(title)) {
        const cached = this.titleToCodeCache.get(title);
        if (cached) result.set(title, cached);
        continue;
      }
      missingTitles.push(title);
    }

    if (missingTitles.length === 0) {
      return result;
    }

    const titleToQid = await this.fetchWikibaseItemsForTitles(missingTitles);
    const uniqueQids = [...new Set([...titleToQid.values()])];
    const qidToCode = await this.fetchAirportCodesForQids(uniqueQids);

    for (const title of missingTitles) {
      const qid = titleToQid.get(canonicalizeTitle(title));
      if (!qid) {
        this.titleToCodeCache.set(title, null);
        continue;
      }

      const code = qidToCode.get(qid) ?? null;
      if (!code) {
        this.titleToCodeCache.set(title, null);
        continue;
      }

      const resolved = { ...code, resolvedTitle: title };
      this.titleToCodeCache.set(title, resolved);
      result.set(title, resolved);
    }

    return result;
  }

  private async fetchWikibaseItemsForTitles(titles: string[]): Promise<Map<string, string>> {
    const output = new Map<string, string>();
    const chunks = chunk(titles, 40);

    for (const chunkTitles of chunks) {
      const pagePropsUrl = buildQueryUrl(WIKIPEDIA_API_URL, {
        action: "query",
        prop: "pageprops",
        titles: chunkTitles.join("|"),
        format: "json",
        formatversion: "2",
        redirects: "1"
      });

      try {
        const pagePropsJson = await fetchJson<WikipediaPagePropsResponse>(pagePropsUrl);
        const pages = pagePropsJson.query?.pages ?? [];

        for (const page of pages) {
          const wikibaseItem = page.pageprops?.wikibase_item;
          if (!wikibaseItem || page.missing) continue;
          const canonical = canonicalizeTitle(page.title ?? "");
          if (!canonical) continue;
          output.set(canonical, wikibaseItem);
        }
      } catch (error) {
        logger.warn({ error, chunkSize: chunkTitles.length }, "Failed to fetch Wikipedia pageprops batch");
      }
    }

    return output;
  }

  private async fetchAirportCodesForQids(
    qids: string[]
  ): Promise<Map<string, { code: string; codeType: "IATA" | "ICAO" }>> {
    const output = new Map<string, { code: string; codeType: "IATA" | "ICAO" }>();
    const chunks = chunk(qids, 40);

    for (const qidChunk of chunks) {
      const entityUrl = buildQueryUrl("https://www.wikidata.org/w/api.php", {
        action: "wbgetentities",
        ids: qidChunk.join("|"),
        props: "claims",
        format: "json"
      });

      try {
        const entityJson = await fetchJson<WikidataBatchEntitiesResponse>(entityUrl);
        const entities = entityJson.entities ?? {};

        for (const [qid, entity] of Object.entries(entities)) {
          const iata = extractClaimCode(entity, "P238");
          const icao = extractClaimCode(entity, "P239");
          const resolved =
            iata && iata.length === 3
              ? { code: iata, codeType: "IATA" as const }
              : icao && icao.length === 4
                ? { code: icao, codeType: "ICAO" as const }
                : null;

          if (resolved) output.set(qid, resolved);
        }
      } catch (error) {
        logger.warn({ error, chunkSize: qidChunk.length }, "Failed to fetch Wikidata entity batch");
      }
    }

    return output;
  }

  normalizeRoute(raw: RawWikipediaRoute): NormalizedRoute | null {
    const originCode = normalizeCode(raw.originCode);
    const destinationCode = normalizeCode(raw.destinationCode);

    if (!originCode || !destinationCode) return null;
    if (originCode === destinationCode) return null;

    return {
      originCode,
      destinationCode,
      originCodeType: raw.originCodeType,
      destinationCodeType: raw.destinationCodeType,
      airlineCode: null,
      airlineCodeType: null,
      durationMinutes: null,
      durationText: null,
      durationSource: DurationSource.unknown,
      distanceKm: null,
      routeType: RouteType.inferred,
      isActive: true,
      sourceMetadata: {
        source: "wikipedia",
        sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(raw.sourceAirportPageTitle.replace(/\s+/g, "_"))}`,
        sourceKey: `${originCode}:${destinationCode}:wikipedia`,
        sourceSection: raw.sourceSection,
        sourceAirportPageTitle: raw.sourceAirportPageTitle,
        destinationAirportPageTitle: raw.destinationAirportPageTitle
      }
    };
  }

  private async resolveAirportWikipediaTitle(code: string): Promise<string | null> {
    const searchQueries = [`"${code}" airport`, `${code} airport`, `${code} international airport`];

    for (const query of searchQueries) {
      const url = buildQueryUrl(WIKIPEDIA_API_URL, {
        action: "query",
        list: "search",
        srsearch: query,
        srlimit: "8",
        format: "json",
        formatversion: "2"
      });
      const json = await fetchJson<WikipediaSearchResponse>(url);
      const hits = json.query?.search ?? [];

      const exactAirport = hits.find((hit) => isLikelyAirportTitle(hit.title));
      if (exactAirport) {
        return exactAirport.title;
      }
    }

    return null;
  }

  private async resolveAirlinesDestinationsSection(
    pageTitle: string
  ): Promise<{ index: string; line: string } | null> {
    const url = buildQueryUrl(WIKIPEDIA_API_URL, {
      action: "parse",
      page: pageTitle,
      prop: "sections",
      format: "json",
      formatversion: "2",
      redirects: "1"
    });
    const json = await fetchJson<WikipediaSectionsResponse>(url);
    const sections = json.parse?.sections ?? [];

    const preferred = sections.find((section) => {
      const line = section.line.toLowerCase();
      return line.includes("airlines and destination");
    });
    if (preferred) return preferred;

    const fallback = sections.find((section) => section.line.toLowerCase().includes("destinations"));
    return fallback ?? null;
  }

  private async fetchSectionHtml(pageTitle: string, sectionIndex: string): Promise<string> {
    const url = buildQueryUrl(WIKIPEDIA_API_URL, {
      action: "parse",
      page: pageTitle,
      prop: "text",
      section: sectionIndex,
      format: "json",
      formatversion: "2",
      redirects: "1"
    });
    const json = await fetchJson<WikipediaSectionHtmlResponse>(url);
    return json.parse?.text ?? "";
  }

  private extractDestinationAirportTitles(sectionHtml: string): string[] {
    const rows = sectionHtml.split(/<tr[^>]*>/i).slice(1);
    const titles = new Set<string>();

    for (const row of rows) {
      const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) => match[1]);
      if (cells.length < 2) continue;

      const destinationCell = cells[1];
      const destinationLinks = extractWikiLinks(destinationCell);
      for (const linkTitle of destinationLinks) {
        if (!isLikelyAirportTitle(linkTitle)) continue;
        titles.add(stripTags(linkTitle));
      }
    }

    return [...titles];
  }

}
