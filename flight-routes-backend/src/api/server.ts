import Fastify from "fastify";
import cors from "@fastify/cors";
import { ZodError } from "zod";
import { airportRoutes } from "./routes/airports.routes";
import { airlinesRoutes } from "./routes/airlines.routes";
import { adminImportRoutes } from "./routes/admin-import.routes";
import { healthRoutes } from "./routes/health.routes";

export async function buildServer() {
  const app = Fastify({
    logger: true
  });

  await app.register(cors, {
    origin: true
  });

  await app.register(healthRoutes);
  await app.register(airportRoutes);
  await app.register(airlinesRoutes);
  await app.register(adminImportRoutes);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        message: "Validation error",
        issues: error.issues
      });
    }

    app.log.error(error);
    return reply.code(500).send({
      message: "Internal server error"
    });
  });

  return app;
}
