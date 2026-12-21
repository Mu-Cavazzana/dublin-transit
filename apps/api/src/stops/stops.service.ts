import { Injectable } from '@nestjs/common';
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
}

const toSummary = ({ locationType, ...row }: StopRow): StopSummary => ({
  ...row,
  isStation: locationType === 1,
});

/** Reads one row more than the limit, to tell whether the list was cut. */
function toList(rows: StopRow[], limit: number): StopList {
  return { stops: rows.slice(0, limit).map(toSummary), truncated: rows.length > limit };
}

/**
 * Stops a rider can pick: standalone stops and stations. Platforms that belong to a station
 * are left out, since the station's arrivals already list them.
 */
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
      SELECT stop_id AS id, stop_code AS code, stop_name AS name,
             stop_lat AS lat, stop_lon AS lon, location_type AS "locationType"
      FROM stops
      WHERE parent_station IS NULL
        AND location_type IN (0, 1)
        AND (stop_code = ${query} OR unaccent(stop_name) ILIKE unaccent(${contains}))
      ORDER BY COALESCE(stop_code = ${query}, false) DESC,
               unaccent(stop_name) ILIKE unaccent(${startsWith}) DESC,
               stop_name, stop_id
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
      SELECT stop_id AS id, stop_code AS code, stop_name AS name,
             stop_lat AS lat, stop_lon AS lon, location_type AS "locationType"
      FROM stops
      WHERE parent_station IS NULL
        AND location_type IN (0, 1)
        AND stop_lat BETWEEN ${box.minLat} AND ${box.maxLat}
        AND stop_lon BETWEEN ${box.minLon} AND ${box.maxLon}
      ORDER BY power(stop_lat - ${centreLat}, 2) + power((stop_lon - ${centreLon}) * ${lonScale}, 2),
               stop_id
      LIMIT ${limit + 1}`;
    return toList(rows, limit);
  }
}
