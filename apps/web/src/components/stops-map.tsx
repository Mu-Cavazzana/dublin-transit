'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
} from 'maplibre-gl';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StopSummary } from '@/lib/api';
import { DEFAULT_ZOOM, DUBLIN_CENTRE, type LngLat, MAP_STYLE_URL } from '@/lib/geo';

export interface MapView {
  southWest: LngLat;
  northEast: LngLat;
  centre: LngLat;
  zoom: number;
}

/** Ask the map to move. Change `seq` to move again to the same place. */
export interface CameraTarget {
  centre: LngLat;
  zoom?: number;
  seq: number;
}

interface StopsMapProps {
  stops: StopSummary[];
  selectedId?: string | null;
  onSelect?: (stop: StopSummary) => void;
  onViewChange?: (view: MapView) => void;
  userPosition?: LngLat | null;
  camera?: CameraTarget | null;
  /**
   * Nothing takes the space under the map. When this changes, the map grows or shrinks at its
   * bottom edge, and what it shows does not move.
   */
  uncovered?: boolean;
  initialCentre?: LngLat;
  initialZoom?: number;
  /** A static map that only shows where things are. */
  interactive?: boolean;
  className?: string;
  label: string;
}

const EMPTY = { type: 'FeatureCollection', features: [] } as const;

/** Luas stops take the colour of their line; every other stop is black. */
const STOP_COLOUR: ExpressionSpecification = [
  'match',
  ['get', 'line'],
  'red',
  '#e2231a',
  'green',
  '#00a14b',
  '#000000',
];

function toFeatures(stops: StopSummary[]) {
  return {
    type: 'FeatureCollection' as const,
    features: stops.map((stop) => ({
      type: 'Feature' as const,
      id: stop.id,
      properties: { id: stop.id, line: stop.luas?.line ?? '' },
      geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
    })),
  };
}

function readView(map: MapLibreMap): MapView {
  const bounds = map.getBounds();
  const centre = map.getCenter();
  return {
    southWest: [bounds.getWest(), bounds.getSouth()],
    northEast: [bounds.getEast(), bounds.getNorth()],
    centre: [centre.lng, centre.lat],
    zoom: map.getZoom(),
  };
}

/** About what a phone shows around a point at the default zoom, for when there is no map to ask. */
function viewAround([lon, lat]: LngLat): MapView {
  return {
    southWest: [lon - 0.005, lat - 0.003],
    northEast: [lon + 0.005, lat + 0.003],
    centre: [lon, lat],
    zoom: DEFAULT_ZOOM,
  };
}

/** A MapLibre map of stops: black dots, Luas stops in their line's colour, the selected one larger. */
export function StopsMap({
  stops,
  selectedId = null,
  onSelect,
  onViewChange,
  userPosition = null,
  camera = null,
  uncovered = false,
  initialCentre = DUBLIN_CENTRE,
  initialZoom = DEFAULT_ZOOM,
  interactive = true,
  className,
  label,
}: StopsMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const userMarker = useRef<Marker | null>(null);
  /** The map exists and can move, or it could not be built and never will. */
  const [settled, setSettled] = useState(false);
  /** The style is on screen, so stops can be drawn. */
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // The map is built again when the user comes back to the page: it starts where it was, and
  // does not repeat the last move.
  const lastPlace = useRef<{ centre: LngLat; zoom: number } | null>(null);
  const lastMove = useRef<number | null>(null);

  // Callbacks change on every render; keep the latest without rebuilding the map.
  const latest = useRef({ stops, onSelect, onViewChange });
  useEffect(() => {
    latest.current = { stops, onSelect, onViewChange };
  });
  const showView = useCallback((view: MapView) => {
    lastPlace.current = view;
    latest.current.onViewChange?.(view);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;

    const build = async () => {
      const maplibre = await import('maplibre-gl');
      if (cancelled || !container.current) {
        return;
      }
      maplibre.setWorkerUrl('/maplibre-gl-worker.mjs');
      map = new maplibre.Map({
        container: container.current,
        style: MAP_STYLE_URL,
        center: lastPlace.current?.centre ?? initialCentre,
        zoom: lastPlace.current?.zoom ?? initialZoom,
        interactive,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      map.touchZoomRotate.disableRotation();
      mapRef.current = map;

      let styled = false;
      map.on('style.load', () => {
        styled = true;
        setFailed(false);
      });
      map.on('error', ({ error }) => {
        console.error(error);
        // Without its style the map stays blank. After that, an error is only a missing tile.
        if (!styled) setFailed(true);
      });
      map.on('load', () => {
        if (!map) return;
        map.addSource('stops', { type: 'geojson', data: EMPTY });
        map.addLayer({
          id: 'stops',
          type: 'circle',
          source: 'stops',
          paint: {
            'circle-color': STOP_COLOUR,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 15, 5, 17, 8],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 1.5,
          },
        });
        map.addLayer({
          id: 'stops-selected',
          type: 'circle',
          source: 'stops',
          filter: ['==', ['get', 'id'], ''],
          paint: {
            'circle-color': STOP_COLOUR,
            'circle-radius': 13,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 3,
          },
        });
        map.on('click', 'stops', (event) => {
          const id = event.features?.[0]?.properties?.id as string | undefined;
          const stop = latest.current.stops.find((candidate) => candidate.id === id);
          if (stop) latest.current.onSelect?.(stop);
        });
        map.on('mouseenter', 'stops', () => {
          if (map) map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'stops', () => {
          if (map) map.getCanvas().style.cursor = '';
        });
        setReady(true);
      });
      map.on('moveend', () => {
        if (map) showView(readView(map));
      });
      setSettled(true);
      showView(readView(map));
    };

    build().catch((error: unknown) => {
      // The library did not download, or this browser has no WebGL. The rest of the page works
      // without a map, but it needs a place to list stops from.
      if (cancelled) return;
      console.error(error);
      setFailed(true);
      setSettled(true);
      showView(viewAround(lastPlace.current?.centre ?? initialCentre));
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      userMarker.current = null;
      setSettled(false);
      setReady(false);
      setFailed(false);
    };
    // The map is built once; later changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('stops');
    if (ready && source) source.setData(toFeatures(stops));
  }, [ready, stops]);

  useEffect(() => {
    if (ready) mapRef.current?.setFilter('stops-selected', ['==', ['get', 'id'], selectedId ?? '']);
  }, [ready, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (!userPosition) {
      userMarker.current?.remove();
      userMarker.current = null;
      return;
    }
    void import('maplibre-gl').then((maplibre) => {
      if (!userMarker.current) {
        const dot = document.createElement('div');
        dot.className =
          'size-[18px] rounded-full border-[3px] border-white bg-you shadow-[0_0_0_10px_rgb(39_110_241_/_0.16)]';
        dot.setAttribute('aria-hidden', 'true');
        userMarker.current = new maplibre.Marker({ element: dot })
          .setLngLat(userPosition)
          .addTo(map);
      } else {
        userMarker.current.setLngLat(userPosition);
      }
    });
  }, [ready, userPosition]);

  // MapLibre keeps the centre when its size changes, which moves everything else. This is done
  // before the browser paints, so that no part of the map is blank.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map || map.isMoving()) return;
    const { clientWidth, clientHeight } = map.getContainer();
    map.jumpTo({ center: map.unproject([clientWidth / 2, clientHeight / 2]) });
    map.resize();
    map.redraw();
  }, [uncovered]);

  useEffect(() => {
    if (!settled || !camera || camera.seq === lastMove.current) return;
    lastMove.current = camera.seq;
    const map = mapRef.current;
    if (map) {
      const { centre, zoom = map.getZoom() } = camera;
      // The user may open another page before the map gets there.
      lastPlace.current = { centre, zoom };
      map.flyTo({ center: centre, zoom });
    } else {
      showView(viewAround(camera.centre));
    }
  }, [settled, camera, showView]);

  // MapLibre's stylesheet makes its container `position: relative`, so the caller's layout
  // classes go on a wrapper instead.
  return (
    <div role="region" aria-label={label} className={className}>
      <div ref={container} className="size-full" />
      {failed && (
        <p
          role="status"
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
        >
          The map could not load.
        </p>
      )}
    </div>
  );
}
