import { ScopeType } from "@prisma/client";
import { importQueue } from "./import-queue";
import { ImportJobService } from "../services/import-job.service";
import { ImportTaskPayload } from "../types/import";
import { resolveCountryCode } from "../utils/country-codes";

export class ImportDispatcherService {
  private readonly jobService = new ImportJobService();

  async enqueue(payload: ImportTaskPayload): Promise<{ importJobId: string; queueJobId: string }> {
    const job = await this.jobService.createQueuedJob(payload);

    const queueJob = await importQueue.add("ingest", {
      importJobId: job.id
    });

    return {
      importJobId: job.id,
      queueJobId: String(queueJob.id)
    };
  }

  async enqueueSeedUs(includeMajorInternational = true, commandText?: string) {
    return this.enqueue({
      scopeType: ScopeType.nationwide,
      scopeValue: "US",
      includeMajorInternational,
      commandText
    });
  }

  async enqueueAddCountry(country: string, commandText?: string) {
    const scopeValue = resolveCountryCode(country) ?? country.trim();
    return this.enqueue({
      scopeType: ScopeType.country,
      scopeValue,
      commandText
    });
  }

  async enqueueAddMajorInternational(commandText?: string) {
    return this.enqueue({
      scopeType: ScopeType.major_international,
      scopeValue: "major",
      commandText,
      adapterNames: ["ourairports"],
      skipRoutes: true
    });
  }

  async enqueueRefresh(scopeType: ScopeType, scopeValue: string, commandText?: string) {
    const normalizedScopeValue =
      scopeType === ScopeType.country ? resolveCountryCode(scopeValue) ?? scopeValue.trim() : scopeValue.trim();

    return this.enqueue({
      scopeType,
      scopeValue: normalizedScopeValue,
      commandText,
      refreshRoutesOnly: true
    });
  }

  async enqueueAirportSync(airportCode: string, commandText?: string) {
    return this.enqueue({
      scopeType: ScopeType.airport,
      scopeValue: airportCode,
      commandText,
      refreshRoutesOnly: false
    });
  }
}
