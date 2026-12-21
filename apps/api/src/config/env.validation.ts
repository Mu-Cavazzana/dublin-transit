import { z } from 'zod';

/**
 * Schema for the environment variables the API needs.
 * The app fails fast on startup if any of them is missing or invalid.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // Origins of the web app allowed to call the API from a browser (CORS), comma-separated.
  WEB_ORIGIN: z
    .string()
    .default('http://localhost:3001')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1)),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Optional: without it the realtime worker stays off.
  NTA_API_KEY: z.string().optional(),
  // NTA GTFS-Realtime TripUpdates feed (protocol buffer).
  GTFSR_TRIP_UPDATES_URL: z.url().default('https://api.nationaltransport.ie/gtfsr/v2/TripUpdates'),
  // How often the realtime worker polls the feed.
  GTFSR_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(10).default(60),
  // Static timetable that matches the NTA GTFS-Realtime feed.
  GTFS_STATIC_URL: z
    .url()
    .default('https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip'),
  // Luas forecasting API: the stop list and the next trams per stop. Needs no key.
  LUAS_API_URL: z.url().default('https://luasforecasts.rpa.ie/xml/get.ashx'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
