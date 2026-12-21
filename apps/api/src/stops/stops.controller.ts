import type { StopList } from '@dublin-transit/contract';
import { BadRequestException, Controller, Get, ParseIntPipe, Query } from '@nestjs/common';
import { TextPipe } from '../common/text.pipe';
import {
  BBOX_DEFAULT_LIMIT,
  BBOX_MAX_LIMIT,
  checkLimit,
  parseBoundingBox,
  parseSearchQuery,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
} from './stops-query';
import { StopsService } from './stops.service';

@Controller('stops')
export class StopsController {
  constructor(private readonly stops: StopsService) {}

  /**
   * Lists stops, either matching a search (`?q=`) or inside an area of the map
   * (`?bbox=minLon,minLat,maxLon,maxLat`).
   */
  @Get()
  find(
    @Query('q', TextPipe) q?: string,
    @Query('bbox', TextPipe) bbox?: string,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ): Promise<StopList> {
    if ((q === undefined) === (bbox === undefined)) {
      throw new BadRequestException('Pass either q (a search) or bbox (an area of the map)');
    }
    if (q !== undefined) {
      return this.stops.search(
        parseSearchQuery(q),
        checkLimit(limit ?? SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT),
      );
    }
    return this.stops.inBoundingBox(
      parseBoundingBox(bbox!),
      checkLimit(limit ?? BBOX_DEFAULT_LIMIT, BBOX_MAX_LIMIT),
    );
  }
}
