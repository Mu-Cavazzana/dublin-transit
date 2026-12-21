// MapLibre runs its map rendering in a web worker that it loads from a separate file.
// The bundler cannot see that file, so copy it into public/ where the app can serve it.
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(import.meta.resolve('maplibre-gl/dist/maplibre-gl-worker.mjs'));
const target = fileURLToPath(new URL('../public/maplibre-gl-worker.mjs', import.meta.url));

mkdirSync(fileURLToPath(new URL('../public/', import.meta.url)), { recursive: true });
copyFileSync(source, target);
