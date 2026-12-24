import type { StopArrivals } from '@dublin-transit/contract';
import {
  BadRequestException,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { TextPipe } from '../common/text.pipe';
import { ArrivalsService } from './arrivals.service';

export const DEFAULT_LIMIT = 10;
/** More than the busiest stops of Dublin have in two hours, so a page can ask for all of them. */
export const MAX_LIMIT = 200;

@Controller('stops')
export class ArrivalsController {
  constructor(private readonly arrivals: ArrivalsService) {}

  /** Next arrivals at a stop: the timetable, adjusted with realtime predictions. */
  @Get(':id/arrivals')
  getArrivals(
    @Param('id', TextPipe) stopId: string,
    @Query('limit', new DefaultValuePipe(DEFAULT_LIMIT), ParseIntPipe) limit: number,
  ): Promise<StopArrivals> {
    if (limit < 1 || limit > MAX_LIMIT) {
      throw new BadRequestException(`limit must be between 1 and ${MAX_LIMIT}`);
    }
    return this.arrivals.getArrivals(stopId, limit);
  }
}
