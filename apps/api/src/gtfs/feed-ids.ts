import { GtfsParseError, type GtfsRow, optional } from './gtfs-parsers';

/** How the rows of a GTFS file are told apart, and which rows of other files they need. */
export interface FileIds {
  name: string;
  /** The columns that must be different in every row. */
  id?: string[];
  /** The columns that hold the id of a row in another file, with the name of that file. */
  needs?: Record<string, string>;
}

/** Only agency_id can be missing here: a feed with a single operator does not need it. */
const valueOf = (row: GtfsRow, column: string) => optional(row, column) ?? 'default';

const idOf = (columns: string[], row: GtfsRow) =>
  columns.length === 1
    ? valueOf(row, columns[0])
    : columns.map((column) => valueOf(row, column)).join(', ');

/**
 * Remembers the ids of a feed while it is read, to find repeated rows and rows that point to
 * something that is not there. PostgreSQL would stop the whole import at the first of them.
 */
export class FeedIds {
  private readonly added = new Map<string, Set<string>>();
  private readonly leftOut = new Map<string, Set<string>>();

  /** Remembers a row, or throws a GtfsParseError when it is repeated or points to nothing. */
  add(file: FileIds, row: GtfsRow): void {
    for (const [column, parent] of Object.entries(file.needs ?? {})) {
      const id = valueOf(row, column);
      if (!this.added.get(parent)?.has(id)) {
        throw new GtfsParseError(`${column} "${id}" is not in ${parent}`);
      }
    }
    if (!file.id) return;
    const id = idOf(file.id, row);
    const ids = this.idsIn(this.added, file.name);
    if (ids.has(id)) {
      throw new GtfsParseError(`${file.id.join(', ')} "${id}" is repeated`);
    }
    ids.add(id);
  }

  /** Remembers a row that is not imported on purpose. */
  leaveOut(file: FileIds, row: GtfsRow): void {
    if (file.id) this.idsIn(this.leftOut, file.name).add(idOf(file.id, row));
  }

  /** True when the row depends on one that is not imported on purpose. */
  isLeftOut(file: FileIds, row: GtfsRow): boolean {
    // Most imports of the whole feed leave nothing out.
    if (this.leftOut.size === 0) return false;
    return Object.entries(file.needs ?? {}).some(([column, parent]) =>
      this.leftOut.get(parent)?.has(valueOf(row, column)),
    );
  }

  private idsIn(files: Map<string, Set<string>>, name: string): Set<string> {
    let ids = files.get(name);
    if (!ids) files.set(name, (ids = new Set()));
    return ids;
  }
}
