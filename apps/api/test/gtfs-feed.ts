import { createWriteStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';
import { ZipFile } from 'yazl';

const FIXTURE_DIR = join(__dirname, 'fixtures/gtfs');

/** The text of each GTFS file, by file name. */
export type Feed = Record<string, string>;

/** The small feed in test/fixtures/gtfs. */
export async function fixtureFeed(): Promise<Feed> {
  const names = await readdir(FIXTURE_DIR);
  const texts = await Promise.all(names.map((name) => readFile(join(FIXTURE_DIR, name), 'utf8')));
  return Object.fromEntries(names.map((name, index) => [name, texts[index]]));
}

/** Writes a feed as a GTFS zip. */
export async function writeZip(path: string, feed: Feed): Promise<string> {
  const zip = new ZipFile();
  for (const [name, text] of Object.entries(feed)) {
    // Nested folder on purpose: the importer must match files by base name.
    zip.addBuffer(Buffer.from(text), `feed/${name}`);
  }
  zip.end();
  await finished(zip.outputStream.pipe(createWriteStream(path)));
  return path;
}
