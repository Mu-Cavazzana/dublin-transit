import type { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { Client, DatabaseError } from 'pg';
import { from as copyFrom } from 'pg-copy-streams';

const SCHEMA = 'gtfs_staging';
/** Any fixed number: it tells this lock apart from other advisory locks in the database. */
const IMPORT_LOCK = 4837;

const UNIQUE_VIOLATION = '23505';
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * The swap needs the tables for itself. It asks for less than a second at a time, so riders'
 * queries never wait longer than that behind it, and it gives way before PostgreSQL looks for
 * deadlocks (after 1 second) and cancels one of their queries.
 */
const SWAP_LOCK_TIMEOUT = '500ms';
const SWAP_PAUSE_MS = 1000;
const SWAP_ATTEMPTS = 60;

const isError = (error: unknown, code: string) =>
  error instanceof DatabaseError && error.code === code;

/** The constraints and indexes of the current tables, as SQL without a schema name. */
interface Definitions {
  keys: string[];
  indexes: string[];
  foreignKeys: string[];
}

/**
 * A new copy of the timetable tables, filled next to the current ones. Riders keep reading the
 * current tables until swap() puts the new ones in their place, all at once.
 */
export class StagingTimetable {
  private readonly logger = new Logger(StagingTimetable.name);
  private definitions: Definitions = { keys: [], indexes: [], foreignKeys: [] };

  private constructor(
    private readonly client: Client,
    private readonly tables: string[],
  ) {}

  /**
   * Connects and takes the import lock, or fails when another import has it. PostgreSQL frees
   * the lock when the connection ends, also when the process dies.
   */
  static async open(connectionString: string, tables: string[]): Promise<StagingTimetable> {
    const client = new Client({ connectionString });
    const staging = new StagingTimetable(client, tables);
    // Without a listener, a lost connection would end the process. The query fails anyway.
    client.on('error', (error) => staging.logger.error(`Lost the connection: ${error.message}`));
    await client.connect();
    const { rows } = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [IMPORT_LOCK],
    );
    if (!rows[0].locked) {
      await client.end();
      throw new Error('Another GTFS import is running');
    }
    return staging;
  }

  /** Creates the empty tables, without keys or indexes: loading is much faster that way. */
  async create(): Promise<void> {
    this.definitions = await this.readDefinitions();
    await this.dropSchema();
    await this.client.query(`CREATE SCHEMA ${SCHEMA}`);
    // From here on, a table name without a schema means the new table.
    await this.client.query(`SET search_path TO ${SCHEMA}, public`);
    for (const table of this.tables) {
      await this.client.query(
        `CREATE TABLE ${SCHEMA}.${table} (LIKE public.${table} INCLUDING DEFAULTS)`,
      );
    }
  }

  /** A stream that loads rows in the COPY text format into a table. */
  copyInto(table: string, columns: string[]): Writable {
    return this.client.query(copyFrom(`COPY ${table} (${columns.join(', ')}) FROM STDIN`));
  }

  /** Runs a statement on the new tables. Returns how many rows it changed. */
  async run(sql: string): Promise<number> {
    const { rowCount } = await this.client.query(sql);
    return rowCount ?? 0;
  }

  /** Adds the primary keys. `onRepeated` has to remove the repeated rows that stop one. */
  async addKeys(onRepeated: () => Promise<void>): Promise<void> {
    for (const sql of this.definitions.keys) {
      try {
        await this.client.query(sql);
      } catch (error) {
        if (!isError(error, UNIQUE_VIOLATION)) throw error;
        await onRepeated();
        await this.client.query(sql);
      }
    }
  }

  /** Adds the indexes and foreign keys, and the statistics PostgreSQL plans queries with. */
  async addIndexes(): Promise<void> {
    for (const sql of [...this.definitions.indexes, ...this.definitions.foreignKeys]) {
      await this.client.query(sql);
    }
    await this.client.query(`ANALYZE ${this.tables.join(', ')}`);
  }

  /** Replaces the current tables with the new ones in one short transaction. */
  async swap(): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.trySwap();
        return;
      } catch (error) {
        // Fails only without a connection, and then the first error says more.
        await this.client.query('ROLLBACK').catch(() => undefined);
        if (!isError(error, LOCK_NOT_AVAILABLE) || attempt === SWAP_ATTEMPTS) throw error;
        await sleep(SWAP_PAUSE_MS);
      }
    }
  }

  /** Removes what is left of the new tables, frees the lock and disconnects. */
  async close(): Promise<void> {
    try {
      await this.dropSchema();
    } catch (error) {
      // The next import removes it.
      this.logger.warn(`Could not drop ${SCHEMA}: ${(error as Error).message}`);
    } finally {
      await this.client.end();
    }
  }

  private async trySwap(): Promise<void> {
    await this.client.query('BEGIN');
    await this.client.query(`SET LOCAL lock_timeout = '${SWAP_LOCK_TIMEOUT}'`);
    const current = this.tables.map((table) => `public.${table}`);
    await this.client.query(`DROP TABLE ${current.join(', ')}`);
    for (const table of this.tables) {
      // Its keys and indexes move with it, and keep their names.
      await this.client.query(`ALTER TABLE ${SCHEMA}.${table} SET SCHEMA public`);
    }
    await this.client.query('COMMIT');
  }

  private async dropSchema(): Promise<void> {
    await this.client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  }

  /**
   * Reads the definitions from the current tables, so a migration that changes them needs no
   * change here. Run it before the search path changes: PostgreSQL only leaves out the schema
   * name of tables that are on the path.
   */
  private async readDefinitions(): Promise<Definitions> {
    const { rows: constraints } = await this.client.query<{ sql: string; foreign: boolean }>(
      `SELECT format('ALTER TABLE %I ADD CONSTRAINT %I %s', t.relname, c.conname,
                     pg_get_constraintdef(c.oid)) AS sql,
              c.contype = 'f' AS "foreign"
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       WHERE t.relnamespace = 'public'::regnamespace AND t.relname = ANY($1)
         AND c.contype IN ('p', 'u', 'f', 'c')
       ORDER BY t.relname, c.conname`,
      [this.tables],
    );
    const { rows: indexes } = await this.client.query<{ sql: string }>(
      `SELECT pg_get_indexdef(i.indexrelid, 0, true) AS sql
       FROM pg_index i
       JOIN pg_class t ON t.oid = i.indrelid
       WHERE t.relnamespace = 'public'::regnamespace AND t.relname = ANY($1)
         -- The index of a key comes with the key.
         AND NOT EXISTS (
           SELECT 1 FROM pg_constraint c
           WHERE c.conindid = i.indexrelid AND c.contype IN ('p', 'u'))
       ORDER BY 1`,
      [this.tables],
    );
    return {
      keys: constraints.filter((row) => !row.foreign).map((row) => row.sql),
      indexes: indexes.map((row) => row.sql),
      foreignKeys: constraints.filter((row) => row.foreign).map((row) => row.sql),
    };
  }
}
