import { describe, expect, it } from 'vitest';
import { distanceMetres, formatWalk, toBboxParam } from './geo';

describe('distanceMetres', () => {
  it('measures the distance between two Dublin stops', () => {
    // Westmoreland Street to Heuston Station is about 2.2 km as the crow flies.
    const metres = distanceMetres([-6.25929, 53.34622], [-6.29366, 53.34587]);
    expect(metres).toBeGreaterThan(2200);
    expect(metres).toBeLessThan(2350);
  });

  it('is zero for the same point', () => {
    expect(distanceMetres([-6.26, 53.35], [-6.26, 53.35])).toBe(0);
  });
});

describe('formatWalk', () => {
  it.each([
    [10, '1 min walk'],
    [240, '3 min walk'],
    [3000, '38 min walk'],
    [4520, '4.5 km away'],
  ])('%p m → %s', (metres, expected) => {
    expect(formatWalk(metres)).toBe(expected);
  });
});

describe('toBboxParam', () => {
  it('orders the corners as minLon,minLat,maxLon,maxLat', () => {
    expect(toBboxParam([-6.2651234, 53.344], [-6.255, 53.3501])).toBe(
      '-6.26512,53.34400,-6.25500,53.35010',
    );
  });
});
