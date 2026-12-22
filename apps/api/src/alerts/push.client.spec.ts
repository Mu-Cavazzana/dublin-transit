import { createDecipheriv, createECDH, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer } from 'node:stream/consumers';
import type { AlertMessage } from '@dublin-transit/contract';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { generateVAPIDKeys } from 'web-push';
import type { Env } from '../config/env.validation';
import type { PushKeysService } from './push-keys.service';
import { PushClient } from './push.client';

const message: AlertMessage = {
  type: 'leave',
  alertId: '7f1c1f5e-3a0b-4c55-9a55-0f3f6f2f9d10',
  stop: { id: '8220DB000319', name: 'Westmoreland Street' },
  route: '46A',
  headsign: 'Dún Laoghaire',
  expectedArrival: '2026-12-17T10:07:00.000Z',
};

/** What a browser does with the body of a notification (RFC 8291). */
function decrypt(body: Buffer, browser: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const serverKey = body.subarray(21, 21 + body[20]);
  const encrypted = body.subarray(21 + body[20]);

  const hkdf = (secret: Buffer, from: Buffer, info: string | Buffer, length: number) =>
    Buffer.from(hkdfSync('sha256', secret, from, info, length));
  const info = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    browser.getPublicKey(),
    Buffer.from(serverKey),
  ]);
  const secret = hkdf(browser.computeSecret(serverKey), auth, info, 32);
  const decipher = createDecipheriv(
    'aes-128-gcm',
    hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16),
    hkdf(secret, salt, 'Content-Encoding: nonce\0', 12),
  );
  decipher.setAuthTag(encrypted.subarray(-16));
  const text = Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]);
  // After the text comes a 2, which marks the end of the last part.
  return text.subarray(0, text.lastIndexOf(2)).toString();
}

describe('PushClient', () => {
  const serverKeys = generateVAPIDKeys();
  const browser = createECDH('prime256v1');
  browser.generateKeys();
  const auth = randomBytes(16);

  let pushService: Server;
  let origin: string;
  let answer: { status: number; headers?: Record<string, string>; body?: string };
  let received: { url?: string; headers: IncomingHttpHeaders; body: Buffer }[];
  let logError: jest.SpyInstance;
  let logWarning: jest.SpyInstance;

  const client = new PushClient(
    { get: () => 'https://transit.example' } as unknown as ConfigService<Env, true>,
    { get: () => Promise.resolve(serverKeys) } as PushKeysService,
  );
  const send = (endpoint = `${origin}/send/abc`) =>
    client.send(
      {
        endpoint,
        p256dh: browser.getPublicKey('base64url'),
        auth: auth.toString('base64url'),
      },
      message,
      420,
    );

  beforeAll(async () => {
    pushService = createServer((request, response) => {
      void buffer(request).then((body) => {
        received.push({ url: request.url, headers: request.headers, body });
        response.writeHead(answer.status, answer.headers).end(answer.body);
      });
    });
    await new Promise<void>((resolve) => pushService.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(pushService.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    received = [];
    answer = { status: 201 };
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    logWarning = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    pushService.close();
  });

  it('sends a message that only the browser can read', async () => {
    await expect(send()).resolves.toBe('sent');

    const [{ url, headers, body }] = received;
    expect(url).toBe('/send/abc');
    expect(headers).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '420', urgency: 'high' });
    expect(body.toString()).not.toContain('Westmoreland');
    expect(JSON.parse(decrypt(body, browser, auth))).toEqual(message);
  });

  it('signs the request with the keys of the server, and says how to reach it', async () => {
    await send();

    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(received[0].headers.authorization!)!;
    expect(key).toBe(serverKeys.publicKey);

    const [header, claims, signature] = token.split('.');
    const point = Buffer.from(key, 'base64url');
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    };
    expect(
      verify(
        'sha256',
        Buffer.from(`${header}.${claims}`),
        { key: jwk, format: 'jwk', dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({
      aud: origin,
      sub: 'https://transit.example',
    });
  });

  it.each([404, 410])('knows that the browser no longer wants them (%i)', async (status) => {
    answer = { status };

    await expect(send()).resolves.toBe('unsubscribed');
  });

  it.each([429, 500, 503])('can try again after a temporary problem (%i)', async (status) => {
    answer = { status };

    await expect(send()).resolves.toBe('unavailable');
  });

  it('can try again when it cannot reach the push service', async () => {
    // A port where nothing listens.
    await expect(send('http://127.0.0.1:65535/send/abc')).resolves.toBe('unavailable');

    expect(logWarning).toHaveBeenCalledWith(
      expect.stringMatching(/127\.0\.0\.1:65535.*ECONNREFUSED/),
    );
  });

  it('gives up when the push service refuses the message, and logs why', async () => {
    answer = { status: 403, body: '{"reason":"BadJwtToken"}' };

    await expect(send()).resolves.toBe('refused');

    expect(logError).toHaveBeenCalledWith(expect.stringMatching(/403.*BadJwtToken/));
    // Whoever has the whole address can send notifications to that device.
    expect(logError).not.toHaveBeenCalledWith(expect.stringContaining('/send/abc'));
  });

  it('does not follow a redirect to another place', async () => {
    answer = { status: 307, headers: { location: `${origin}/elsewhere` } };

    await expect(send()).resolves.toBe('refused');

    expect(received).toHaveLength(1);
  });
});
