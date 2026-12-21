import { Module } from '@nestjs/common';
import { LuasForecastModule } from '../luas/luas-forecast.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { ArrivalsController } from './arrivals.controller';
import { ArrivalsService } from './arrivals.service';

@Module({
  imports: [RealtimeModule, LuasForecastModule],
  controllers: [ArrivalsController],
  providers: [ArrivalsService],
})
export class ArrivalsModule {}
