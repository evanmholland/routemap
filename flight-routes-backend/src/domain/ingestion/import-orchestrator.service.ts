import { ScopeType, SourceEntityType } from "@prisma/client";
import { AdapterRegistry } from "./adapter-registry";
import { ImportJobService } from "../services/import-job.service";
import { AirportUpsertService } from "../services/airport-upsert.service";
import { AirlineUpsertService } from "../services/airline-upsert.service";
import { RouteUpsertService } from "../services/route-upsert.service";
import { SourceRecordService } from "../services/source-record.service";
import { ImportStats, ImportTaskPayload } from "../types/import";
import { logger } from "../../lib/logger";
import { isRouteSourceAdapter } from "../adapters/source-adapter";

export class ImportOrchestratorService {
  private readonly adapterRegistry = new AdapterRegistry();
  private readonly jobService = new ImportJobService();
  private readonly airportService = new AirportUpsertService();
  private readonly airlineService = new AirlineUpsertService();
  private readonly routeService = new RouteUpsertService();
  private readonly sourceRecordService = new SourceRecordService();

  async run(importJobId: string): Promise<void> {
    const stats: ImportStats = {
      insertedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0
    };

    const job = await this.jobService.getById(importJobId);
    if (!job) {
      throw new Error(`Import job not found: ${importJobId}`);
    }

    const payload = (job.payload as ImportTaskPayload | null) ?? {
      scopeType: job.scopeType,
      scopeValue: job.scopeValue
    };

    const scope = {
      scopeType: payload.scopeType,
      scopeValue: payload.scopeValue
    };

    const adapters = this.adapterRegistry.byNames(payload.adapterNames);

    await this.jobService.markRunning(importJobId);
    await this.jobService.setSourceAdapters(
      importJobId,
      adapters.map((adapter) => adapter.getSourceName())
    );
    await this.jobService.appendLog(
      importJobId,
      `Starting import for scope ${scope.scopeType}:${scope.scopeValue} with adapters ${adapters
        .map((a) => a.getSourceName())
        .join(", ")}`
    );

    try {
      if (!payload.refreshRoutesOnly) {
        await this.ingestAirports(importJobId, payload, adapters, stats);
        await this.ingestAirlines(importJobId, scope, adapters, stats);
      }

      if (!payload.skipRoutes) {
        await this.ingestRoutes(importJobId, scope, adapters, stats);
      }

      await this.jobService.markCompleted(importJobId, stats);
      await this.jobService.appendLog(importJobId, "Import completed successfully");
    } catch (error) {
      stats.failedCount += 1;
      await this.jobService.markFailed(importJobId, error, stats);
      await this.jobService.appendLog(importJobId, `Import failed: ${String(error)}`);
      logger.error({ error, importJobId }, "Import failed");
      throw error;
    }
  }

  private async ingestAirports(
    importJobId: string,
    payload: ImportTaskPayload,
    adapters: ReturnType<AdapterRegistry["all"]>,
    stats: ImportStats
  ): Promise<void> {
    for (const adapter of adapters) {
      if (!adapter.fetchAirports || !adapter.normalizeAirport) {
        continue;
      }

      const rows = await adapter.fetchAirports({
        scope: { scopeType: payload.scopeType, scopeValue: payload.scopeValue }
      });

      await this.jobService.appendLog(
        importJobId,
        `${adapter.getSourceName()}: fetched ${rows.length} airport rows`
      );

      await this.processAirportRows(importJobId, rows, adapter, stats);

      if (payload.scopeType === ScopeType.nationwide && payload.includeMajorInternational) {
        const majorRows = await adapter.fetchAirports({
          scope: { scopeType: ScopeType.major_international, scopeValue: "major" }
        });
        await this.jobService.appendLog(
          importJobId,
          `${adapter.getSourceName()}: fetched ${majorRows.length} major international airport rows`
        );
        await this.processAirportRows(importJobId, majorRows, adapter, stats);
      }
    }
  }

  private async processAirportRows(
    importJobId: string,
    rows: unknown[],
    adapter: ReturnType<AdapterRegistry["all"]>[number],
    stats: ImportStats
  ) {
    let processed = 0;
    for (const raw of rows) {
      try {
        const normalized = adapter.normalizeAirport?.(raw);
        if (!normalized) {
          stats.skippedCount += 1;
          continue;
        }

        const result = await this.airportService.upsert(normalized);
        countAction(stats, result.action);

        await this.sourceRecordService.upsert({
          entityType: SourceEntityType.airport,
          entityId: result.airportId,
          sourceName: adapter.getSourceName(),
          sourceKey: normalized.iata ?? normalized.icao ?? normalized.faaLid ?? normalized.name,
          sourceUrl: adapter.getSourceBaseUrl(),
          rawExternalId:
            (normalized.sourceMetadata?.rawId as string | undefined) ??
            normalized.iata ??
            normalized.icao ??
            normalized.faaLid,
          fetchedAt: new Date(),
          rawPayload: normalized.sourceMetadata
        });
      } catch (error) {
        stats.failedCount += 1;
        logger.warn({ error }, "Failed to upsert airport row");
      }

      processed += 1;
      if (processed % 1000 === 0) {
        await this.jobService.appendLog(importJobId, `${adapter.getSourceName()}: processed ${processed} airports`);
      }
    }
  }

  private async ingestAirlines(
    importJobId: string,
    scope: { scopeType: ScopeType; scopeValue: string },
    adapters: ReturnType<AdapterRegistry["all"]>,
    stats: ImportStats
  ): Promise<void> {
    for (const adapter of adapters) {
      if (!adapter.fetchAirlines || !adapter.normalizeAirline) {
        continue;
      }

      const rows = await adapter.fetchAirlines({ scope });
      await this.jobService.appendLog(
        importJobId,
        `${adapter.getSourceName()}: fetched ${rows.length} airline rows`
      );

      let processed = 0;
      for (const raw of rows) {
        try {
          const normalized = adapter.normalizeAirline(raw);
          if (!normalized) {
            stats.skippedCount += 1;
            continue;
          }

          const result = await this.airlineService.upsert(normalized);
          countAction(stats, result.action);

          await this.sourceRecordService.upsert({
            entityType: SourceEntityType.airline,
            entityId: result.airlineId,
            sourceName: adapter.getSourceName(),
            sourceKey: normalized.iata ?? normalized.icao ?? normalized.normalizedName,
            sourceUrl: adapter.getSourceBaseUrl(),
            rawExternalId: normalized.iata ?? normalized.icao ?? normalized.normalizedName,
            fetchedAt: new Date(),
            rawPayload: normalized.sourceMetadata
          });
        } catch (error) {
          stats.failedCount += 1;
          logger.warn({ error }, "Failed to upsert airline row");
        }

        processed += 1;
        if (processed % 1000 === 0) {
          await this.jobService.appendLog(importJobId, `${adapter.getSourceName()}: processed ${processed} airlines`);
        }
      }
    }
  }

  private async ingestRoutes(
    importJobId: string,
    scope: { scopeType: ScopeType; scopeValue: string },
    adapters: ReturnType<AdapterRegistry["all"]>,
    stats: ImportStats
  ): Promise<void> {
    for (const adapter of adapters) {
      if (!isRouteSourceAdapter(adapter)) {
        continue;
      }

      const rows = await adapter.fetchRoutes({ scope });
      await this.jobService.appendLog(
        importJobId,
        `${adapter.getSourceName()}: fetched ${rows.length} route rows`
      );

      let processed = 0;
      for (const raw of rows) {
        try {
          const normalized = adapter.normalizeRoute(raw);
          if (!normalized) {
            stats.skippedCount += 1;
            continue;
          }

          const result = await this.routeService.upsert(normalized, scope);
          countAction(stats, result.action);

          if (result.routeId) {
            const sourceKey =
              typeof normalized.sourceMetadata?.sourceKey === "string"
                ? normalized.sourceMetadata.sourceKey
                : [
                    normalized.originCode,
                    normalized.destinationCode,
                    normalized.airlineCode ?? "none",
                    normalized.airlineCodeType ?? "unknown",
                    normalized.routeType
                  ].join(":");

            await this.sourceRecordService.upsert({
              entityType: SourceEntityType.route,
              entityId: result.routeId,
              sourceName: adapter.getSourceName(),
              sourceKey,
              sourceUrl: adapter.getSourceBaseUrl(),
              rawExternalId: sourceKey,
              fetchedAt: new Date(),
              rawPayload: normalized.sourceMetadata
            });
          }
        } catch (error) {
          stats.failedCount += 1;
          logger.warn({ error }, "Failed to upsert route row");
        }

        processed += 1;
        if (processed % 2500 === 0) {
          await this.jobService.appendLog(importJobId, `${adapter.getSourceName()}: processed ${processed} routes`);
          await this.jobService.updateStats(importJobId, stats);
        }
      }
    }
  }
}

function countAction(stats: ImportStats, action: "inserted" | "updated" | "skipped") {
  if (action === "inserted") {
    stats.insertedCount += 1;
    return;
  }

  if (action === "updated") {
    stats.updatedCount += 1;
    return;
  }

  stats.skippedCount += 1;
}
