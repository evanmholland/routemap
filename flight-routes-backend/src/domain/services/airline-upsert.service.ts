import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { NormalizedAirline } from "../types/import";

export type UpsertAction = "inserted" | "updated" | "skipped";

export class AirlineUpsertService {
  async upsert(input: NormalizedAirline): Promise<{ action: UpsertAction; airlineId: string }> {
    const existing = await this.findExisting(input);
    const data: Prisma.AirlineUncheckedCreateInput = {
      iata: input.iata,
      icao: input.icao,
      name: input.name,
      normalizedName: input.normalizedName,
      country: input.country,
      isActive: input.isActive,
      sourceMetadata: input.sourceMetadata as Prisma.InputJsonValue
    };

    if (!existing) {
      const created = await prisma.airline.create({ data });
      return { action: "inserted", airlineId: created.id };
    }

    const updateData: Prisma.AirlineUncheckedUpdateInput = {
      iata: existing.iata ?? data.iata,
      icao: existing.icao ?? data.icao,
      name: data.name,
      normalizedName: data.normalizedName,
      country: data.country,
      isActive: data.isActive,
      sourceMetadata: data.sourceMetadata
    };

    if (!hasAirlineChanges(existing, updateData)) {
      return { action: "skipped", airlineId: existing.id };
    }

    const updated = await prisma.airline.update({ where: { id: existing.id }, data: updateData });
    return { action: "updated", airlineId: updated.id };
  }

  async resolveByCode(code: string, codeType: "IATA" | "ICAO" | null) {
    if (!code || !codeType) return null;

    if (codeType === "IATA") {
      return prisma.airline.findUnique({ where: { iata: code } });
    }

    return prisma.airline.findUnique({ where: { icao: code } });
  }

  private async findExisting(input: NormalizedAirline) {
    if (input.iata) {
      const byIata = await prisma.airline.findUnique({ where: { iata: input.iata } });
      if (byIata) return byIata;
    }

    if (input.icao) {
      const byIcao = await prisma.airline.findUnique({ where: { icao: input.icao } });
      if (byIcao) return byIcao;
    }

    return prisma.airline.findFirst({
      where: {
        normalizedName: input.normalizedName,
        country: input.country
      }
    });
  }
}

function hasAirlineChanges(
  existing: {
    iata: string | null;
    icao: string | null;
    name: string;
    normalizedName: string;
    country: string | null;
    isActive: boolean;
  },
  next: Prisma.AirlineUncheckedUpdateInput
): boolean {
  return (
    existing.iata !== (next.iata as string | null) ||
    existing.icao !== (next.icao as string | null) ||
    existing.name !== (next.name as string) ||
    existing.normalizedName !== (next.normalizedName as string) ||
    existing.country !== (next.country as string | null) ||
    existing.isActive !== (next.isActive as boolean)
  );
}
