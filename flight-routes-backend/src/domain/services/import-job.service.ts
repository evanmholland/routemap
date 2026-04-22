import { ImportJobStatus, Prisma, ScopeType } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { ImportStats, ImportTaskPayload } from "../types/import";

export class ImportJobService {
  async createQueuedJob(payload: ImportTaskPayload) {
    return prisma.importJob.create({
      data: {
        scopeType: payload.scopeType,
        scopeValue: payload.scopeValue,
        commandText: payload.commandText,
        status: ImportJobStatus.queued,
        payload: payload as Prisma.InputJsonValue,
        sourceAdapters: payload.adapterNames ? (payload.adapterNames as Prisma.InputJsonValue) : undefined,
        logs: [] as Prisma.InputJsonValue
      }
    });
  }

  async getById(id: string) {
    return prisma.importJob.findUnique({ where: { id } });
  }

  async markRunning(id: string): Promise<void> {
    await prisma.importJob.update({
      where: { id },
      data: {
        status: ImportJobStatus.running,
        startedAt: new Date()
      }
    });
  }

  async appendLog(id: string, line: string): Promise<void> {
    const job = await prisma.importJob.findUnique({ where: { id }, select: { logs: true } });
    const logs = Array.isArray(job?.logs) ? [...job.logs] : [];
    logs.push(`[${new Date().toISOString()}] ${line}`);

    await prisma.importJob.update({ where: { id }, data: { logs: logs as Prisma.InputJsonValue } });
  }

  async setSourceAdapters(id: string, adapters: string[]): Promise<void> {
    await prisma.importJob.update({
      where: { id },
      data: {
        sourceAdapters: adapters as Prisma.InputJsonValue
      }
    });
  }

  async updateStats(id: string, stats: Partial<ImportStats>): Promise<void> {
    await prisma.importJob.update({
      where: { id },
      data: {
        insertedCount: stats.insertedCount,
        updatedCount: stats.updatedCount,
        skippedCount: stats.skippedCount,
        failedCount: stats.failedCount
      }
    });
  }

  async markCompleted(id: string, stats: ImportStats): Promise<void> {
    await prisma.importJob.update({
      where: { id },
      data: {
        status: ImportJobStatus.completed,
        completedAt: new Date(),
        insertedCount: stats.insertedCount,
        updatedCount: stats.updatedCount,
        skippedCount: stats.skippedCount,
        failedCount: stats.failedCount
      }
    });
  }

  async markFailed(id: string, error: unknown, stats: ImportStats): Promise<void> {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    await prisma.importJob.update({
      where: { id },
      data: {
        status: ImportJobStatus.failed,
        completedAt: new Date(),
        errorSummary: message,
        insertedCount: stats.insertedCount,
        updatedCount: stats.updatedCount,
        skippedCount: stats.skippedCount,
        failedCount: stats.failedCount
      }
    });
  }

  static refreshScope(scopeValue: string): { scopeType: ScopeType; scopeValue: string } {
    const trimmed = scopeValue.trim();
    if (!trimmed) {
      return { scopeType: ScopeType.refresh, scopeValue: "us" };
    }

    return { scopeType: ScopeType.refresh, scopeValue: trimmed };
  }
}
