import { ECDH } from 'node:crypto';
import type { NewAlert } from '@dublin-transit/contract';
import { z } from 'zod';
import { isPushService } from './push-services';

/** An id of the timetable. PostgreSQL cannot search for a null character. */
const id = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !value.includes('\0'), 'must not have a null character');

/** The public key of the browser: a point of the P-256 curve. */
function isPublicKey(value: string): boolean {
  const key = Buffer.from(value, 'base64url');
  try {
    ECDH.convertKey(key, 'prime256v1');
    return key.length === 65;
  } catch {
    return false;
  }
}

/** The body of `POST /alerts`. */
export const newAlertSchema = z.object({
  stopId: id,
  tripId: id,
  scheduledArrival: z.iso.datetime(),
  walkMinutes: z.int().min(1).max(60),
  subscription: z.object({
    endpoint: z.string().max(2048).refine(isPushService, 'must be the push service of a browser'),
    keys: z.object({
      p256dh: z.string().max(100).refine(isPublicKey, 'must be a P-256 public key'),
      auth: z
        .string()
        .max(100)
        .refine((value) => Buffer.from(value, 'base64url').length === 16, 'must have 16 bytes'),
    }),
  }),
}) satisfies z.ZodType<NewAlert>;
