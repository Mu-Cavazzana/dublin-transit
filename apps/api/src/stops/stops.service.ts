import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { LuasLine } from '../luas/luas-xml';
import { PrismaService } from '../prisma/prisma.service';
import { escapeLike, type BoundingBox } from './stops-query';

export interface StopSummary {
  id: string;
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  /** A station groups several platforms; its arrivals include all of them. */
  isStation: boolean;
  /** Set for a Luas stop, which groups the platforms of both directions. */
  luas: { code: string; line: LuasLine } | null;
}

export interface StopList {
  stops: StopSummary[];
  /** True when more stops matched than the limit allowed. */
  truncated: boolean;
}

interface StopRow {
  id: string;
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  locationType: number;
  luasCode: string | null;
  luasLine: LuasLine | null;
}

const toSummary = ({ locationType, luasCode, luasLine, ...row }: StopRow): StopSummary => ({
  ...row,
  isStation: locationType === 1 || luasCode !== null,
  luas: luasCode !== null && luasLine !== null ? { code: luasCode, line: luasLine } : null,
});

/** Reads one row more than the limit, to tell whether the list was cut. */
function toList(rows: StopRow[], limit: number): StopList {
  return { stops: rows.slice(0, limit).map(toSummary), truncated: rows.length > limit };
}

/** Stops with the Luas stop they belong to, if any. */
const SELECT_STOPS = Prisma.sql`
  SELECT s.stop_id AS id, s.stop_code AS code, s.stop_name AS name,
         s.stop_lat AS lat, s.stop_lon AS lon, s.location_type AS "locationType",
         lp.luas_code AS "luasCode", ls.line::text AS "luasLine"
  FROM stops s
  LEFT JOIN luas_platforms lp ON lp.stop_id = s.stop_id
  LEFT JOIN luas_stops ls ON ls.luas_code = lp.luas_code`;

/**
 * Leaves out the platforms that belong to a station, since the station's arrivals already
 * list them. A Luas stop has one platform per direction and no station, so it is listed once,
 * by its first platform.
 */
const PICKABLE = Prisma.sql`
  s.parent_station IS NULL
  AND s.location_type IN (0, 1)
  AND NOT EXISTS (
    SELECT 1 FROM luas_platforms other
    JOIN stops other_stop ON other_stop.stop_id = other.stop_id
    WHERE other.luas_code = lp.luas_code AND other.stop_id < s.stop_id
  )`;

/** Stops a rider can pick: standalone stops, stations and Luas stops. */
@Injectable()
export class StopsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Finds stops by code or name, ignoring case and accents. An exact stop code comes first,
   * then names that start with the query, then names that contain it.
   */
  async search(query: string, limit: number): Promise<StopList> {
    const contains = `%${escapeLike(query)}%`;
    const startsWith = `${escapeLike(query)}%`;
    const rows = await this.prisma.$queryRaw<StopRow[]>`
      ${SELECT_STOPS}
      WHERE ${PICKABLE}
        AND (s.stop_code = ${query} OR unaccent(s.stop_name) ILIKE unaccent(${contains}))
      ORDER BY COALESCE(s.stop_code = ${query}, false) DESC,
               unaccent(s.stop_name) ILIKE unaccent(${startsWith}) DESC,
               s.stop_name, s.stop_id
      LIMIT ${limit + 1}`;
    return toList(rows, limit);
  }

  /** Stops inside an area of the map, closest to its centre first. */
  async inBoundingBox(box: BoundingBox, limit: number): Promise<StopList> {
    const centreLat = (box.minLat + box.maxLat) / 2;
    const centreLon = (box.minLon + box.maxLon) / 2;
    // A degree of longitude shrinks towards the poles; scale it so distances compare fairly.
    const lonScale = Math.cos((centreLat * Math.PI) / 180);
    const rows = await this.prisma.$queryRaw<StopRow[]>`
      ${SELECT_STOPS}
      WHERE ${PICKABLE}
        AND s.stop_lat BETWEEN ${box.minLat} AND ${box.maxLat}
        AND s.stop_lon BETWEEN ${box.minLon} AND ${box.maxLon}
      ORDER BY power(s.stop_lat - ${centreLat}, 2) + power((s.stop_lon - ${centreLon}) * ${lonScale}, 2),
               s.stop_id
      LIMIT ${limit + 1}`;
    return toList(rows, limit);
  }
}
