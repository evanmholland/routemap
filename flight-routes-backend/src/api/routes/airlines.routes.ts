import { FastifyInstance } from "fastify";
import { z } from "zod";
import { QueryService } from "../../domain/services/query.service";
import { paginationQuerySchema } from "../schemas/common";

const airlinesQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().optional()
});

export async function airlinesRoutes(app: FastifyInstance) {
  const queryService = new QueryService();

  app.get("/airlines", async (request, reply) => {
    const query = airlinesQuerySchema.parse(request.query);

    const data = await queryService.listAirlines({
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
}
