import { MAP_STYLE_URL } from './geo';

interface SecurityHeadersOptions {
  /** Where the page finds the API: a path on its own server, or an address. */
  apiUrl: string;
  development: boolean;
}

/** Headers that tell the browser what a page of the app may load, call and use. */
export function securityHeaders({ apiUrl, development }: SecurityHeadersOptions) {
  const api = apiUrl.startsWith('/') ? [] : [new URL(apiUrl).origin];
  const policy: Record<string, string[]> = {
    'default-src': ["'self'"],
    // Next.js writes small scripts into each page. A nonce for them would mean building every page
    // again on every visit. React uses eval in development only.
    'script-src': ["'self'", "'unsafe-inline'", ...(development ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    // MapLibre draws the images of the map from data that it already has.
    'img-src': ["'self'", 'blob:', 'data:'],
    'connect-src': ["'self'", new URL(MAP_STYLE_URL).origin, ...api],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };

  return [
    {
      key: 'Content-Security-Policy',
      value: Object.entries(policy)
        .map(([kind, sources]) => [kind, ...sources].join(' '))
        .join('; '),
    },
    // For browsers that do not know frame-ancestors.
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=()' },
  ];
}
