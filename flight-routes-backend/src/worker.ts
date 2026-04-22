import { Worker } from "bullmq";
import { prisma } from "./db/prisma";
import { logger } from "./lib/logger";
import { createRedisConnection, IMPORT_QUEUE_NAME } from "./domain/jobs/import-queue";
import { ImportOrchestratorService } from "./domain/ingestion/import-orchestrator.service";

async function startWorker() {
  await prisma.$connect();

  const orchestrator = new ImportOrchestratorService();
  const worker = new Worker(
    IMPORT_QUEUE_NAME,
    async (job) => {
      const importJobId = job.data?.importJobId as string | undefined;
      if (!importJobId) {
        throw new Error("Missing importJobId in queue payload");
      }

      logger.info({ importJobId, queueJobId: job.id }, "Processing import job");
      await orchestrator.run(importJobId);
      logger.info({ importJobId, queueJobId: job.id }, "Import job completed");
    },
    {
      connection: createRedisConnection(),
      concurrency: 1
    }
  );

  worker.on("failed", (job, error) => {
    logger.error({ importJobId: job?.data?.importJobId, error }, "Worker job failed");
  });

  worker.on("error", (error) => {
    logger.error({ error }, "Worker error");
  });

  const shutdown = async () => {
    logger.info("Shutting down worker");
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorker().catch(async (error) => {
  logger.error({ error }, "Failed to start worker");
  await prisma.$disconnect();
  process.exit(1);
});
