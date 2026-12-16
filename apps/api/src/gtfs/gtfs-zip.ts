import type { Readable } from 'node:stream';
import { parse } from 'csv-parse';
import yauzl from 'yauzl';
import type { GtfsRow } from './gtfs-parsers';

/**
 * Read-only access to the .txt files of a GTFS zip.
 * Files are streamed straight from the zip, so a large stop_times.txt
 * is never fully loaded into memory.
 */
export class GtfsZip {
  private constructor(
    private readonly zip: yauzl.ZipFile,
    private readonly entries: Map<string, yauzl.Entry>,
  ) {}

  static async open(path: string): Promise<GtfsZip> {
    const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false });
    const entries = await readEntries(zip);
    return new GtfsZip(zip, entries);
  }

  has(fileName: string): boolean {
    return this.entries.has(fileName);
  }

  /** Streams the rows of a GTFS file, one object per CSV line, keyed by header. */
  async *rows(fileName: string): AsyncGenerator<GtfsRow> {
    const entry = this.entries.get(fileName);
    if (!entry) {
      throw new Error(`${fileName} not found in the GTFS zip`);
    }
    const stream: Readable = await this.zip.openReadStreamPromise(entry);
    const parser = stream.pipe(
      parse({
        columns: (header: string[]) => header.map((column) => column.trim()),
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
      }),
    );
    for await (const row of parser) {
      yield row as GtfsRow;
    }
  }

  close(): void {
    this.zip.close();
  }
}

function readEntries(zip: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>();
    zip.on('entry', (entry: yauzl.Entry) => {
      // Some feeds put the files inside a folder; only the base name matters.
      const name = entry.fileName.split('/').pop();
      if (name?.endsWith('.txt')) {
        entries.set(name, entry);
      }
      zip.readEntry();
    });
    zip.once('end', () => resolve(entries));
    zip.once('error', reject);
    zip.readEntry();
  });
}
