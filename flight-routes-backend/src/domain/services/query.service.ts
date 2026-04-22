import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";

export class QueryService {
  async listAirports(input: {
    limit: number;
    offset: number;
    countryCode?: string;
    airportType?: string;
    majorOnly?: boolean;
  }) {
    return prisma.airport.findMany({
      where: {
        isActive: true,
        ...(input.countryCode ? { countryCode: input.countryCode.toUpperCase() } : {}),
        ...(input.airportType ? { airportType: input.airportType } : {}),
        ...(input.majorOnly ? { isMajorInternational: true } : {})
      },
      take: input.limit,
      skip: input.offset,
      orderBy: [{ isMajorInternational: "desc" }, { iata: "asc" }, { name: "asc" }],
      select: {
        id: true,
        iata: true,
        icao: true,
        faaLid: true,
        name: true,
        city: true,
        stateOrRegion: true,
        country: true,
        countryCode: true,
        latitude: true,
        longitude: true,
        timezone: true,
        airportType: true,
        isMajorInternational: true
      }
    });
  }

  async searchAirports(input: { q: string; limit: number; offset: number }) {
    const q = input.q.trim();
    const upper = q.toUpperCase();

    return prisma.airport.findMany({
      where: {
        isActive: true,
        OR: [
          { iata: { startsWith: upper, mode: "insensitive" } },
          { icao: { startsWith: upper, mode: "insensitive" } },
          { faaLid: { startsWith: upper, mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
          { country: { contains: q, mode: "insensitive" } },
          { countryCode: { equals: upper } }
        ]
      },
      take: input.limit,
      skip: input.offset,
      orderBy: [{ isMajorInternational: "desc" }, { iata: "asc" }, { name: "asc" }],
      select: {
        id: true,
        iata: true,
        icao: true,
        faaLid: true,
        name: true,
        city: true,
        stateOrRegion: true,
        country: true,
        countryCode: true,
        latitude: true,
        longitude: true,
        timezone: true,
        airportType: true,
        isMajorInternational: true
      }
    });
  }

  async getAirportById(id: string) {
    return prisma.airport.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            outgoingRoutes: true,
            incomingRoutes: true
          }
        }
      }
    });
  }

  async getAirportRoutes(input: {
    airportId: string;
    airlineId?: string;
    airline?: string;
    direction: "outbound" | "inbound" | "both";
    limit: number;
    offset: number;
  }) {
    const airlineFilters: Prisma.RouteWhereInput[] = [];
    if (input.airlineId) {
      airlineFilters.push({ airlineId: input.airlineId });
    }

    if (input.airline) {
      const token = input.airline.trim();
      const tokenUpper = token.toUpperCase();
      airlineFilters.push({
        airline: {
          OR: [
            { id: token },
            { iata: tokenUpper },
            { icao: tokenUpper },
            { name: { contains: token, mode: "insensitive" } }
          ]
        }
      });
    }

    const where: Prisma.RouteWhereInput = {
      isActive: true,
      ...(airlineFilters.length > 0 ? { AND: airlineFilters } : {}),
      ...(input.direction === "outbound"
        ? { originAirportId: input.airportId }
        : input.direction === "inbound"
          ? { destinationAirportId: input.airportId }
          : {
              OR: [{ originAirportId: input.airportId }, { destinationAirportId: input.airportId }]
            })
    };

    const routes = await prisma.route.findMany({
      where,
      take: input.limit,
      skip: input.offset,
      orderBy: [{ lastSeenAt: "desc" }],
      include: {
        airline: {
          select: {
            id: true,
            name: true,
            iata: true,
            icao: true
          }
        },
        originAirport: {
          select: {
            id: true,
            iata: true,
            icao: true,
            name: true,
            city: true,
            countryCode: true,
            latitude: true,
            longitude: true
          }
        },
        destinationAirport: {
          select: {
            id: true,
            iata: true,
            icao: true,
            name: true,
            city: true,
            countryCode: true,
            latitude: true,
            longitude: true
          }
        }
      }
    });

    return routes.map((route) => {
      const sourceMetadata =
        route.sourceMetadata && typeof route.sourceMetadata === "object"
          ? (route.sourceMetadata as Record<string, unknown>)
          : {};

      return {
        ...route,
        provenance: {
          source: sourceMetadata.source ?? null,
          sourceUrl: sourceMetadata.sourceUrl ?? null,
          duration: sourceMetadata.durationProvenance ?? null
        }
      };
    });
  }

  async listAirlines(input: { q?: string; limit: number; offset: number }) {
    const q = input.q?.trim();

    return prisma.airline.findMany({
      where: {
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { iata: { startsWith: q.toUpperCase(), mode: "insensitive" } },
                { icao: { startsWith: q.toUpperCase(), mode: "insensitive" } }
              ]
            }
          : {})
      },
      take: input.limit,
      skip: input.offset,
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        iata: true,
        icao: true,
        name: true,
        country: true
      }
    });
  }
}
