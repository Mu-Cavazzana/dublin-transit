import { ECDH } from 'node:crypto';
import type { NewAlert } from '@dublin-transit/contract';
import { z } from 'zod';
import { isPushService } from './push-services';

/** An id or a name of an arrival. PostgreSQL cannot search for a null character. */
const text = z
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

const request = z.object({
  stopId: text,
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
});

const busAlert = request.extend({
  // As in the arrival of a bus.
  direction: z.null().optional(),
  tripId: text,
  scheduledArrival: z.iso.datetime(),
});

const tramAlert = request.extend({
  direction: z.enum(['inbound', 'outbound']),
  headsign: text,
  expectedArrival: z.iso.datetime(),
});

/** The body of `POST /alerts`. Only the trams of a live Luas forecast have a direction. */
export const newAlertSchema = z.discriminatedUnion('direction', [
  busAlert,
  tramAlert,
]) satisfies z.ZodType<NewAlert>;
