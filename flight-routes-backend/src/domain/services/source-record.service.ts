import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { ProvenanceInput } from "../types/import";
import { provenanceKey, sha256, stableJson } from "../utils/hashing";

export class SourceRecordService {
  async upsert(input: ProvenanceInput): Promise<void> {
    const payloadJson = input.rawPayload === undefined ? undefined : stableJson(input.rawPayload);
    const checksum = payloadJson ? sha256(payloadJson) : null;
    const key = provenanceKey({
      entityType: input.entityType,
      entityId: input.entityId,
      sourceName: input.sourceName,
      rawExternalId: input.rawExternalId,
      sourceKey: input.sourceKey
    });

    await prisma.sourceRecord.upsert({
      where: { provenanceKey: key },
      create: {
        entityType: input.entityType,
        entityId: input.entityId,
        sourceName: input.sourceName,
        sourceKey: input.sourceKey,
        sourceUrl: input.sourceUrl,
        rawExternalId: input.rawExternalId,
        checksum,
        provenanceKey: key,
        fetchedAt: input.fetchedAt,
        rawPayload: input.rawPayload as Prisma.InputJsonValue | undefined
      },
      update: {
        sourceKey: input.sourceKey,
        sourceUrl: input.sourceUrl,
        checksum,
        fetchedAt: input.fetchedAt,
        rawPayload: input.rawPayload as Prisma.InputJsonValue | undefined
      }
    });
  }
}
