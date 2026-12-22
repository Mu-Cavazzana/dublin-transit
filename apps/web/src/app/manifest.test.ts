import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from './manifest';

/** A PNG starts with an 8-byte signature and a header with its width and height. */
function sizeOfPng(path: string): string {
  const png = readFileSync(new URL(path, import.meta.url));
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

describe('manifest', () => {
  it.each(manifest().icons!)('has $src with the size that it says', ({ src, sizes }) => {
    expect(sizeOfPng(`../../public${src}`)).toBe(sizes);
  });

  // The ones that Chrome asks for before it offers to install an app.
  it('has the icons and the display mode of an installable app', () => {
    const { display, icons } = manifest();
    const sizes = icons!.filter(({ purpose }) => !purpose).map((icon) => icon.sizes);

    expect(sizes).toEqual(['192x192', '512x512']);
    expect(display).toBe('standalone');
  });
});
