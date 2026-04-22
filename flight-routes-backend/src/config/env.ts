import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DEFAULT_ROUTE_CRUISE_KMPH: z.coerce.number().positive().default(780),
  DEFAULT_ROUTE_FIXED_MINUTES: z.coerce.number().min(0).default(20),
  DEFAULT_ROUTE_MIN_BLOCK_MINUTES: z.coerce.number().min(0).default(35)
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
