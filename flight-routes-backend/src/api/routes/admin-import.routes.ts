import { ScopeType } from "@prisma/client";
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { ImportDispatcherService } from "../../domain/jobs/import-dispatcher.service";
import { ImportJobService } from "../../domain/services/import-job.service";
import { parseCommand } from "../../domain/commands/command-router";
import { stateCodeFromInput } from "../../domain/utils/us-states";
import { resolveCountryCode } from "../../domain/utils/country-codes";

const seedUsBodySchema = z
  .object({
    includeMajorInternational: z.boolean().default(true)
  })
  .default({ includeMajorInternational: true });

const addCountryBodySchema = z.object({
  country: z.string().trim().min(2)
});

const refreshBodySchema = z.object({
  scopeValue: z.string().trim().min(1),
  scopeType: z
    .enum([
      ScopeType.country,
      ScopeType.state,
      ScopeType.region,
      ScopeType.airport_set,
      ScopeType.refresh,
      ScopeType.nationwide,
      ScopeType.major_international,
      ScopeType.airport
    ])
    .optional()
});

const commandBodySchema = z.object({
  command: z.string().trim().min(1)
});

export async function adminImportRoutes(app: FastifyInstance) {
  const dispatcher = new ImportDispatcherService();
  const jobService = new ImportJobService();

  app.post("/admin/import/seed-us", async (request, reply) => {
    const body = seedUsBodySchema.parse(request.body ?? {});
    const result = await dispatcher.enqueueSeedUs(body.includeMajorInternational, "seed-us");
    return reply.code(202).send({ status: "queued", ...result });
  });

  app.post("/admin/import/add-country", async (request, reply) => {
    const body = addCountryBodySchema.parse(request.body);
    const result = await dispatcher.enqueueAddCountry(body.country, `add-country ${body.country}`);
    return reply.code(202).send({ status: "queued", ...result });
  });

  app.post("/admin/import/refresh", async (request, reply) => {
    const body = refreshBodySchema.parse(request.body);
    const inferredScopeType = body.scopeType ?? inferRefreshScopeType(body.scopeValue);
    const result = await dispatcher.enqueueRefresh(
      inferredScopeType,
      body.scopeValue,
      `refresh-routes ${body.scopeValue}`
    );
    return reply.code(202).send({ status: "queued", ...result });
  });

  app.post("/admin/import/command", async (request, reply) => {
    const body = commandBodySchema.parse(request.body);
    const parsed = parseCommand(body.command);

    switch (parsed.type) {
      case "seed-us": {
        const result = await dispatcher.enqueueSeedUs(parsed.includeMajorInternational, body.command);
        return reply.code(202).send({ status: "queued", command: parsed.type, ...result });
      }
      case "add-country": {
        const result = await dispatcher.enqueueAddCountry(parsed.country, body.command);
        return reply.code(202).send({ status: "queued", command: parsed.type, ...result });
      }
      case "add-major-international": {
        const result = await dispatcher.enqueueAddMajorInternational(body.command);
        return reply.code(202).send({ status: "queued", command: parsed.type, ...result });
      }
      case "refresh-routes": {
        const result = await dispatcher.enqueueRefresh(parsed.scopeType, parsed.scopeValue, body.command);
        return reply.code(202).send({ status: "queued", command: parsed.type, ...result });
      }
      case "sync-airport": {
        const result = await dispatcher.enqueueAirportSync(parsed.airportCode, body.command);
        return reply.code(202).send({ status: "queued", command: parsed.type, ...result });
      }
      default:
        return reply.code(400).send({ message: "Unsupported command" });
    }
  });

  app.get("/admin/import/jobs/:id", async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params);
    const job = await jobService.getById(params.id);
    if (!job) {
      return reply.code(404).send({ message: "Import job not found" });
    }

    return reply.send({ data: job });
  });
}

function inferRefreshScopeType(scopeValue: string): ScopeType {
  const normalized = scopeValue.trim().toLowerCase();

  if (["us", "usa", "united states", "united states of america"].includes(normalized)) {
    return ScopeType.nationwide;
  }

  const state = stateCodeFromInput(scopeValue);
  if (state) {
    return ScopeType.state;
  }

  if (scopeValue.trim().length === 2) {
    return ScopeType.country;
  }

  if (resolveCountryCode(scopeValue)) {
    return ScopeType.country;
  }

  return ScopeType.country;
}
