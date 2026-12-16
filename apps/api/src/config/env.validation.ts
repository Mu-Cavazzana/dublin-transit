import { z } from 'zod';

/**
 * Schema for the environment variables the API needs.
 * The app fails fast on startup if any of them is missing or invalid.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Optional for now: only the realtime worker (week 2) needs it.
  NTA_API_KEY: z.string().optional(),
  // Static timetable that matches the NTA GTFS-Realtime feed.
  GTFS_STATIC_URL: z
    .url()
    .default('https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
