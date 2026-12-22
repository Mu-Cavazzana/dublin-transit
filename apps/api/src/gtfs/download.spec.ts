import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadFile } from './download';

const VERSION = { etag: '"v1"', lastModified: 'Mon, 21 Dec 2026 01:26:45 GMT' };

describe('downloadFile', () => {
  let server: Server;
  let url: string;
  let workDir: string;
  let destination: string;
  let received: IncomingHttpHeaders;

  beforeAll(async () => {
    // A server with one file, which answers like the ones that publish the timetable.
    server = createServer((request, response) => {
      received = request.headers;
      if (request.url !== '/feed.zip') {
        response.writeHead(403).end();
      } else if (request.headers['if-none-match'] === VERSION.etag) {
        response.writeHead(304).end();
      } else {
        response.writeHead(200, { etag: VERSION.etag, 'last-modified': VERSION.lastModified });
        response.end('content');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed.zip`;
  });

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'download-'));
    destination = join(workDir, 'data/feed.zip');
  });

  afterEach(() => rm(workDir, { recursive: true, force: true }));

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it('saves the file and returns its version', async () => {
    await expect(downloadFile(url, destination)).resolves.toEqual(VERSION);

    expect(await readFile(destination, 'utf8')).toBe('content');
    expect(received).not.toHaveProperty('if-none-match');
    expect(received).not.toHaveProperty('if-modified-since');
  });

  it('downloads nothing when the server still has the known version', async () => {
    await expect(downloadFile(url, destination, VERSION)).resolves.toBeNull();

    expect(received['if-modified-since']).toBe(VERSION.lastModified);
    await expect(readFile(destination)).rejects.toThrow('ENOENT');
  });

  it('downloads the file when the server has another version', async () => {
    const old = { etag: '"v0"', lastModified: null };

    await expect(downloadFile(url, destination, old)).resolves.toEqual(VERSION);

    expect(await readFile(destination, 'utf8')).toBe('content');
  });

  it('fails when the server refuses', async () => {
    await expect(downloadFile(`${url}.old`, destination)).rejects.toThrow('Download failed: 403');
  });
});
