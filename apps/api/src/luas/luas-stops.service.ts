import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LuasClient } from './luas.client';
import { matchPlatforms, type TramPlatform } from './luas-platform-matcher';
import type { LuasLine, LuasStopData } from './luas-xml';

export interface LinkResult {
  stops: number;
  platforms: number;
  unmatchedPlatforms: number;
  stopsWithoutPlatforms: number;
}

/** How many unmatched platforms or stops are named in the log. */
const MAX_LOGGED = 10;

/** A new list needs at least this share of the stored stops of each line. */
const MIN_STOPS_SHARE = 0.8;

/** Reads the line from a GTFS route name such as "Green" or "Red". */
function lineOfRoute(name: string | null): LuasLine | null {
  const lower = (name ?? '').toLowerCase();
  if (lower.includes('red')) return 'red';
  if (lower.includes('green')) return 'green';
  return null;
}

/**
 * Rejects a list that lost many of the stops of a line, or all of them: it is incomplete, since
 * the Luas hardly ever closes a stop.
 */
function checkComplete(stops: LuasStopData[], stored: LuasStopData[]): void {
  if (stops.length === 0) {
    throw new Error('The Luas list has no stops');
  }
  for (const line of ['red', 'green'] as const) {
    const count = stops.filter((stop) => stop.line === line).length;
    const expected = stored.filter((stop) => stop.line === line).length;
    if (count < expected * MIN_STOPS_SHARE) {
      throw new Error(`The Luas list has only ${count} of the ${expected} ${line} line stops`);
    }
  }
}

/** Keeps the Luas stops in the database and links them to their platforms in the GTFS. */
@Injectable()
export class LuasStopsService {
  private readonly logger = new Logger(LuasStopsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: LuasClient,
  ) {}

  /** Downloads the Luas stop list, stores it and links the platforms. */
  async refresh(): Promise<LinkResult> {
    const [stops, stored] = await Promise.all([
      this.client.fetchStops(),
      this.prisma.luasStop.findMany(),
    ]);
    checkComplete(stops, stored);
    return this.link(stops, [
      // Their links go with them, and link() writes the new ones.
      this.prisma.luasStop.deleteMany(),
      this.prisma.luasStop.createMany({ data: stops }),
    ]);
  }

  /**
   * Like refresh(), but when the Luas API fails it links the platforms to the stops already
   * stored, so a GTFS import never fails because of the Luas API.
   */
  async refreshOrLink(): Promise<LinkResult> {
    try {
      return await this.refresh();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not update the Luas stops (${reason}); keeping the stored ones`);
      return this.linkPlatforms();
    }
  }

  /**
   * Links every tram platform in the GTFS to its Luas stop, replacing the current links.
   * Run it after each GTFS import, since the import replaces every stop.
   */
  async linkPlatforms(): Promise<LinkResult> {
    return this.link(await this.prisma.luasStop.findMany({ orderBy: { code: 'asc' } }));
  }

  /**
   * Writes the links in one transaction with `before`, so the stops are never stored without
   * their platforms.
   */
  private async link(
    stops: LuasStopData[],
    before: Prisma.PrismaPromise<unknown>[] = [],
  ): Promise<LinkResult> {
    const match = matchPlatforms(stops, await this.tramPlatforms());

    await this.prisma.$transaction([
      ...before,
      this.prisma.luasPlatform.deleteMany(),
      this.prisma.luasPlatform.createMany({ data: match.links }),
    ]);

    if (match.unmatchedPlatforms.length > 0) {
      const names = match.unmatchedPlatforms
        .slice(0, MAX_LOGGED)
        .map((platform) => `${platform.id} (${platform.name})`);
      this.logger.warn(`Tram platforms with no Luas stop nearby: ${names.join(', ')}`);
    }
    if (match.stopsWithoutPlatforms.length > 0) {
      const codes = match.stopsWithoutPlatforms.slice(0, MAX_LOGGED);
      this.logger.warn(`Luas stops with no platform in the GTFS: ${codes.join(', ')}`);
    }

    const result: LinkResult = {
      stops: stops.length,
      platforms: match.links.length,
      unmatchedPlatforms: match.unmatchedPlatforms.length,
      stopsWithoutPlatforms: match.stopsWithoutPlatforms.length,
    };
    this.logger.log(`Linked ${result.platforms} platforms to ${result.stops} Luas stops`);
    return result;
  }

  /** GTFS stops served by a tram route (route_type 0), with the line of those routes. */
  private async tramPlatforms(): Promise<TramPlatform[]> {
    const rows = await this.prisma.$queryRaw<
      { id: string; name: string; lat: number; lon: number; routes: (string | null)[] }[]
    >`
      SELECT s.stop_id AS id, s.stop_name AS name, s.stop_lat AS lat, s.stop_lon AS lon,
             array_agg(DISTINCT r.route_short_name) AS routes
      FROM routes r
      JOIN trips t ON t.route_id = r.route_id
      JOIN stop_times st ON st.trip_id = t.trip_id
      JOIN stops s ON s.stop_id = st.stop_id
      WHERE r.route_type = 0
      GROUP BY s.stop_id
      ORDER BY s.stop_id`;

    return rows.map(({ routes, ...row }) => {
      const lines = new Set(routes.map(lineOfRoute));
      const [line] = lines;
      return { ...row, line: lines.size === 1 ? line : null };
    });
  }
}
