import { describe, expect, it } from 'vitest';
import { securityHeaders } from './security-headers';

const headersFor = (options: Partial<Parameters<typeof securityHeaders>[0]> = {}) =>
  Object.fromEntries(
    securityHeaders({ apiUrl: '/api', development: false, ...options }).map(({ key, value }) => [
      key,
      value,
    ]),
  );

/** The sources that the page may use for one kind of content. */
const allowed = (kind: string, options?: Parameters<typeof headersFor>[0]) =>
  headersFor(options)
    ['Content-Security-Policy'].split('; ')
    .find((rule) => rule.startsWith(`${kind} `))
    ?.split(' ')
    .slice(1);

describe('securityHeaders', () => {
  it('lets the page call only its own server and the map', () => {
    expect(allowed('default-src')).toEqual(["'self'"]);
    expect(allowed('connect-src')).toEqual(["'self'", 'https://tiles.openfreemap.org']);
  });

  it('also lets it call an API at another address', () => {
    expect(allowed('connect-src', { apiUrl: 'http://192.168.1.20:3000/v1' })).toEqual([
      "'self'",
      'https://tiles.openfreemap.org',
      'http://192.168.1.20:3000',
    ]);
  });

  it('allows eval only in development, where React needs it', () => {
    expect(allowed('script-src')).not.toContain("'unsafe-eval'");
    expect(allowed('script-src', { development: true })).toContain("'unsafe-eval'");
  });

  it('keeps other sites from showing the app inside their pages', () => {
    expect(allowed('frame-ancestors')).toEqual(["'none'"]);
    expect(headersFor()['X-Frame-Options']).toBe('DENY');
  });

  it('keeps the location for the app and turns off what it never uses', () => {
    expect(headersFor()['Permissions-Policy']).toBe('geolocation=(self), camera=(), microphone=()');
  });

  // A copy on the local network has no HTTPS, so the browser would find nothing there.
  it('does not send visitors to HTTPS by itself', () => {
    expect(headersFor()['Content-Security-Policy']).not.toContain('upgrade-insecure-requests');
    expect(headersFor()).not.toHaveProperty('Strict-Transport-Security');
  });
});
