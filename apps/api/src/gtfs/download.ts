import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';

/** What a server says about the version of a file, to ask later whether it has a new one. */
export interface FileVersion {
  etag: string | null;
  lastModified: string | null;
}

/**
 * Downloads a URL to a file on disk, streaming the body instead of buffering it. Returns the
 * version of the file, or null when the server still has the `known` one: then it downloads
 * nothing.
 */
export async function downloadFile(
  url: string,
  destination: string,
  known?: FileVersion,
): Promise<FileVersion | null> {
  const headers = new Headers();
  if (known?.etag) headers.set('if-none-match', known.etag);
  if (known?.lastModified) headers.set('if-modified-since', known.lastModified);

  const response = await fetch(url, { headers });
  if (response.status === 304) {
    return null;
  }
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: ${response.status} ${response.statusText} (${url})`);
  }
  await mkdir(dirname(destination), { recursive: true });
  await pipeline(
    Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
    createWriteStream(destination),
  );
  return {
    etag: response.headers.get('etag'),
    lastModified: response.headers.get('last-modified'),
  };
}
