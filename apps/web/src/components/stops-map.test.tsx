import { act, render, screen } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StopSummary } from '@/lib/api';
import { DUBLIN_CENTRE, type LngLat } from '@/lib/geo';
import { StopsMap, type MapView } from './stops-map';

interface MapOptions {
  center: LngLat;
  zoom: number;
}

/** A stand-in for MapLibre, which needs WebGL. It shows 0.01 degrees around its centre. */
const maplibre = vi.hoisted(() => {
  class FakeMap {
    static built: FakeMap[] = [];
    static broken = false;

    readonly listeners: Record<string, ((event?: unknown) => void)[]> = {};
    readonly source = { setData: vi.fn() };
    readonly flyTo = vi.fn();
    readonly remove = vi.fn();
    readonly setFilter = vi.fn();
    readonly addLayer = vi.fn();
    readonly addSource = vi.fn();
    readonly touchZoomRotate = { disableRotation: vi.fn() };
    centre: [number, number];
    zoom: number;

    constructor(readonly options: { center: [number, number]; zoom: number }) {
      if (FakeMap.broken) throw new Error('Failed to initialize WebGL');
      this.centre = options.center;
      this.zoom = options.zoom;
      FakeMap.built.push(this);
    }

    on(type: string, ...rest: unknown[]) {
      const listener = rest.at(-1) as (event?: unknown) => void;
      (this.listeners[type] ??= []).push(listener);
      return this;
    }
    fire(type: string, event?: unknown) {
      this.listeners[type]?.forEach((listener) => listener(event));
    }
    getSource() {
      return this.source;
    }
    getCenter() {
      return { lng: this.centre[0], lat: this.centre[1] };
    }
    getZoom() {
      return this.zoom;
    }
    getBounds() {
      const [lon, lat] = this.centre;
      return {
        getWest: () => lon - 0.01,
        getSouth: () => lat - 0.01,
        getEast: () => lon + 0.01,
        getNorth: () => lat + 0.01,
      };
    }
  }
  return { FakeMap };
});
vi.mock('maplibre-gl', () => ({
  Map: maplibre.FakeMap,
  setWorkerUrl: vi.fn(),
}));

const { FakeMap } = maplibre;
const heuston: LngLat = [-6.2937, 53.3459];
const noStops: StopSummary[] = [];
const NOTICE = 'The map could not load.';

/** Lets the import of MapLibre finish. */
async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
}
const fire = (type: string, event?: unknown) =>
  act(async () => FakeMap.built.at(-1)!.fire(type, event));

function contains(view: MapView, [lon, lat]: LngLat) {
  return (
    view.southWest[0] < lon &&
    lon < view.northEast[0] &&
    view.southWest[1] < lat &&
    lat < view.northEast[1]
  );
}

describe('StopsMap', () => {
  const onViewChange = vi.fn<(view: MapView) => void>();

  beforeEach(() => {
    FakeMap.built = [];
    FakeMap.broken = false;
    onViewChange.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it('reports the area on screen before the map has drawn anything', async () => {
    render(<StopsMap label="Map" stops={noStops} onViewChange={onViewChange} />);
    await settle();

    expect(onViewChange).toHaveBeenCalledTimes(1);
    expect(contains(onViewChange.mock.calls[0][0], DUBLIN_CENTRE)).toBe(true);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('moves before the map has drawn anything', async () => {
    const { rerender } = render(<StopsMap label="Map" stops={noStops} />);
    await settle();

    rerender(<StopsMap label="Map" stops={noStops} camera={{ centre: heuston, seq: 1 }} />);

    expect(FakeMap.built[0].flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: heuston }),
    );
  });

  it('says that the map could not load, unless only a tile is missing', async () => {
    render(<StopsMap label="Map" stops={noStops} />);
    await settle();

    await fire('error', { error: new TypeError('Failed to fetch') });
    expect(screen.getByText(NOTICE)).toBeInTheDocument();

    await fire('style.load');
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();

    await fire('error', { error: new Error('Tile not found') });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('still reports an area when the browser cannot draw the map', async () => {
    FakeMap.broken = true;
    const { rerender } = render(
      <StopsMap label="Map" stops={noStops} onViewChange={onViewChange} />,
    );
    await settle();

    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(contains(onViewChange.mock.lastCall![0], DUBLIN_CENTRE)).toBe(true);

    rerender(
      <StopsMap
        label="Map"
        stops={noStops}
        onViewChange={onViewChange}
        camera={{ centre: heuston, seq: 1 }}
      />,
    );
    expect(contains(onViewChange.mock.lastCall![0], heuston)).toBe(true);
  });

  it('comes back to the same place after another page was open', async () => {
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <StopsMap label="Map" stops={noStops} camera={{ centre: heuston, seq: 1 }} />
      </Activity>
    );
    const { rerender } = render(page('visible'));
    await settle();
    const [first] = FakeMap.built;
    expect(first.flyTo).toHaveBeenCalledTimes(1);

    // The user then moves the map themselves.
    first.centre = [-6.3, 53.4];
    first.zoom = 17;
    await fire('moveend');
    rerender(page('hidden'));
    expect(first.remove).toHaveBeenCalled();
    rerender(page('visible'));
    await settle();

    const second = FakeMap.built[1];
    const options: MapOptions = second.options;
    expect(options).toMatchObject({ center: [-6.3, 53.4], zoom: 17 });
    expect(second.flyTo).not.toHaveBeenCalled();
  });

  it('comes back to the place it was moving to', async () => {
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <StopsMap label="Map" stops={noStops} camera={{ centre: heuston, zoom: 16, seq: 1 }} />
      </Activity>
    );
    const { rerender } = render(page('visible'));
    await settle();

    // Another page opens before the map gets there.
    rerender(page('hidden'));
    rerender(page('visible'));
    await settle();

    expect(FakeMap.built[1].options).toMatchObject({ center: heuston, zoom: 16 });
  });

  it('draws the stops once the style is ready', async () => {
    const stop: StopSummary = {
      id: '8220GA00074',
      code: null,
      name: 'Ranelagh',
      lat: 53.326,
      lon: -6.256,
      isStation: false,
      luas: { code: 'RAN', line: 'green' },
    };
    render(<StopsMap label="Map" stops={[stop]} selectedId={stop.id} />);
    await settle();
    await fire('load');

    const [data] = FakeMap.built[0].source.setData.mock.lastCall as [{ features: unknown[] }];
    expect(data.features).toEqual([
      expect.objectContaining({
        properties: { id: '8220GA00074', line: 'green' },
        geometry: { type: 'Point', coordinates: [-6.256, 53.326] },
      }),
    ]);
  });
});
