import { PrismaClient } from "@prisma/client";
import { logger } from "../lib/logger";

export const prisma = new PrismaClient({
  log:
    process.env.NODE_ENV === "development"
      ? [
          { emit: "event", level: "query" },
          { emit: "event", level: "warn" },
          { emit: "event", level: "error" }
        ]
      : [
          { emit: "event", level: "warn" },
          { emit: "event", level: "error" }
        ]
});

prisma.$on("warn", (e) => logger.warn({ prisma: e }, "Prisma warning"));
prisma.$on("error", (e) => logger.error({ prisma: e }, "Prisma error"));

if (process.env.NODE_ENV === "development") {
  prisma.$on("query", (e) => {
    logger.debug({ query: e.query, params: e.params, duration: e.duration }, "Prisma query");
  });
}
