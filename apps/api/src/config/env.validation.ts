import { z } from 'zod';

/** Text separated by commas, as a list. */
const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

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
    .transform(list)
    // Browsers send the origin alone, with no path and no slash at the end.
    .pipe(z.array(z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin)).min(1)),
  // Whether the API is behind a proxy that says who the visitor is, in X-Forwarded-For. Without
  // one, any visitor could send that header.
  TRUST_PROXY: z.stringbool().default(false),
  // How many requests each visitor can make.
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Optional: without it the realtime worker stays off.
  NTA_API_KEY: z.string().optional(),
  // NTA GTFS-Realtime TripUpdates feed (protocol buffer).
  GTFSR_TRIP_UPDATES_URL: z.url().default('https://api.nationaltransport.ie/gtfsr/v2/TripUpdates'),
  // How long the realtime worker waits between two calls.
  GTFSR_POLL_INTERVAL_SECONDS: z.coerce
    .number()
    .int()
    .min(60, 'The NTA allows one request every 60 seconds, so use 60 or more')
    .default(60),
  // Static timetable that matches the NTA GTFS-Realtime feed.
  GTFS_STATIC_URL: z
    .url()
    .default('https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip'),
  // The operators to import from it, by any part of their name. Empty imports all of them.
  GTFS_OPERATORS: z.string().default('Dublin Bus,Go-Ahead,Luas').transform(list),
  // Luas forecasting API: the stop list and the next trams per stop. Needs no key.
  LUAS_API_URL: z.url().default('https://luasforecasts.rpa.ie/xml/get.ashx'),
  // Goes with every notification, so that the push services can reach whoever runs this server:
  // the address of a site, or an email address after "mailto:".
  PUSH_CONTACT: z
    .url({ protocol: /^(https|mailto)$/ })
    .default('https://github.com/Mu-Cavazzana/dublin-transit'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
