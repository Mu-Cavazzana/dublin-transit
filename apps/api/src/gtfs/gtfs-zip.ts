import type { Readable } from 'node:stream';
import { parse, type Parser } from 'csv-parse';
import yauzl from 'yauzl';

/** Turns the text of a GTFS file into rows, one object per CSV line, keyed by header. */
export function csvRows(): Parser {
  return parse({
    columns: (header: string[]) => header.map((column) => column.trim()),
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
  });
}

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

  /** The bytes of a GTFS file. Use it in a pipeline(), which passes on the errors of the zip. */
  async read(fileName: string): Promise<Readable> {
    const entry = this.entries.get(fileName);
    if (!entry) {
      throw new Error(`${fileName} not found in the GTFS zip`);
    }
    return this.zip.openReadStreamPromise(entry);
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
