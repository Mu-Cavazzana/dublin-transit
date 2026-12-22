import type { MetadataRoute } from 'next';

/** What a phone or computer needs to install the app. The icons are drawn from icon.svg. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Dublin Transit',
    short_name: 'Dublin Transit',
    description: 'Live Dublin Bus and Luas arrivals: find a stop and see the next departures.',
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#000000',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      // Android cuts this one into the shape of its other icons.
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
