import { vi } from 'vitest';
import { fakeCaches } from './fake-caches';

const toBytes = (base64url: string) => new Uint8Array(Buffer.from(base64url, 'base64url')).buffer;

/**
 * Stands in for what a browser needs for notifications, which jsdom does not have. `answer` is
 * what the user picks when the browser asks for permission.
 */
export function fakePush({ answer = 'granted' as NotificationPermission } = {}) {
  /** The key of each subscription so far. The last one is in use, unless it was given up. */
  const subscribed: string[] = [];
  let current: PushSubscription | null = null;

  const pushManager = {
    getSubscription: () => Promise.resolve(current),
    subscribe: vi.fn(({ applicationServerKey }: { applicationServerKey: string }) => {
      const number = subscribed.push(applicationServerKey);
      current = {
        endpoint: `https://fcm.googleapis.com/fcm/send/${number}`,
        options: { applicationServerKey: toBytes(applicationServerKey), userVisibleOnly: true },
        toJSON: () => ({
          endpoint: `https://fcm.googleapis.com/fcm/send/${number}`,
          expirationTime: null,
          keys: { p256dh: 'key', auth: 'secret' },
        }),
        unsubscribe: () => {
          current = null;
          return Promise.resolve(true);
        },
      } as unknown as PushSubscription;
      return Promise.resolve(current);
    }),
  };

  const notification = {
    permission: 'default' as NotificationPermission,
    requestPermission: vi.fn(() => {
      notification.permission = answer;
      return Promise.resolve(answer);
    }),
  };

  vi.stubGlobal('caches', fakeCaches());
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });
  return { notification, pushManager, subscribed };
}

/** Takes away what vi.unstubAllGlobals() does not. */
export function removeFakePush(): void {
  Reflect.deleteProperty(navigator, 'serviceWorker');
}
