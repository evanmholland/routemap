import { env } from "./config/env";
import { prisma } from "./db/prisma";
import { buildServer } from "./api/server";
import { logger } from "./lib/logger";

async function start() {
  const app = await buildServer();

  await prisma.$connect();
  await app.listen({
    host: "0.0.0.0",
    port: env.PORT
  });

  logger.info({ port: env.PORT }, "API server started");

  const shutdown = async () => {
    logger.info("Shutting down API server");
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch(async (error) => {
  logger.error({ error }, "Failed to start API server");
  await prisma.$disconnect();
  process.exit(1);
});
