import { Module } from '@nestjs/common';
import { LuasClient } from './luas.client';
import { LuasStopsService } from './luas-stops.service';

@Module({
  providers: [LuasClient, LuasStopsService],
  exports: [LuasClient, LuasStopsService],
})
export class LuasModule {}
