import { isPushService } from './push-services';

describe('isPushService', () => {
  it.each([
    ['Chrome, Edge on Android and Samsung Internet', 'https://fcm.googleapis.com/fcm/send/abc:def'],
    ['Chrome Beta and Chromium', 'https://jmt17.google.com/fcm/send/abc:def'],
    ['Firefox', 'https://updates.push.services.mozilla.com/wpush/v2/abc'],
    ['Safari', 'https://web.push.apple.com/abc'],
    ['Edge on Windows', 'https://wns2-db5p.notify.windows.com/w/?token=abc'],
  ])('knows the one of %s', (_browser, endpoint) => {
    expect(isPushService(endpoint)).toBe(true);
  });

  it.each([
    ['another site', 'https://example.com/fcm/send/abc'],
    ['the network of the server', 'https://192.168.1.1/'],
    ['another service of the server', 'http://redis:6379/'],
    ['a name that only ends the same', 'https://evilpush.apple.com/abc'],
    ['a name that only starts the same', 'https://fcm.googleapis.com.example.com/abc'],
    ['a known name as the user', 'https://fcm.googleapis.com@example.com/abc'],
    ['a connection without encryption', 'http://fcm.googleapis.com/fcm/send/abc'],
    ['another port', 'https://fcm.googleapis.com:8443/fcm/send/abc'],
    ['something that is not an address', 'fcm.googleapis.com'],
  ])('refuses %s', (_case, endpoint) => {
    expect(isPushService(endpoint)).toBe(false);
  });
});
