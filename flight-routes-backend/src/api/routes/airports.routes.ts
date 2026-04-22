import { FastifyInstance } from "fastify";
import { z } from "zod";
import { QueryService } from "../../domain/services/query.service";
import { idParamSchema, paginationQuerySchema } from "../schemas/common";

const airportSearchQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1)
});

const airportsListQuerySchema = paginationQuerySchema.extend({
  countryCode: z.string().trim().min(2).max(2).optional(),
  airportType: z.string().trim().min(1).optional(),
  majorOnly: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((val) => (typeof val === "boolean" ? val : val === "true"))
});

const airportRoutesQuerySchema = paginationQuerySchema.extend({
  airlineId: z.string().trim().min(1).optional(),
  airline: z.string().trim().min(1).optional(),
  direction: z.enum(["outbound", "inbound", "both"]).default("outbound")
});

export async function airportRoutes(app: FastifyInstance) {
  const queryService = new QueryService();

  app.get("/airports", async (request, reply) => {
    const query = airportsListQuerySchema.parse(request.query);

    const data = await queryService.listAirports({
      limit: query.limit,
      offset: query.offset,
      countryCode: query.countryCode,
      airportType: query.airportType,
      majorOnly: query.majorOnly
    });

    return reply.send({
      data,
      pagination: {
        limit: query.limit,
        offset: query.offset,
        returned: data.length
      }
    });
  });

  app.get("/airports/search", async (request, reply) => {
    const query = airportSearchQuerySchema.parse(request.query);

    const data = await queryService.searchAirports({
      q: query.q,
      limit: query.limit,
      offset: query.offset
    });

    return reply.send({
      data,
      pagination: {
        limit: query.limit,
        offset: query.offset,
        returned: data.length
      }
    });
  });

  app.get("/airports/:id", async (request, reply) => {
    const params = idParamSchema.parse(request.params);
    const airport = await queryService.getAirportById(params.id);

    if (!airport) {
      return reply.code(404).send({ message: "Airport not found" });
    }

    return reply.send({ data: airport });
  });

  app.get("/airports/:id/routes", async (request, reply) => {
    const params = idParamSchema.parse(request.params);
    const query = airportRoutesQuerySchema.parse(request.query);

    const data = await queryService.getAirportRoutes({
      airportId: params.id,
      airlineId: query.airlineId,
      airline: query.airline,
      direction: query.direction,
      limit: query.limit,
      offset: query.offset
    });

    return reply.send({
      data,
      pagination: {
        limit: query.limit,
        offset: query.offset,
        returned: data.length
      }
    });
  });
}
