import { Module } from '@nestjs/common';
import { LuasForecastService } from './luas-forecast.service';
import { LuasModule } from './luas.module';

/** Live forecasts. Kept apart from LuasModule because it needs Redis, which the CLIs do not load. */
@Module({
  imports: [LuasModule],
  providers: [LuasForecastService],
  exports: [LuasForecastService],
})
export class LuasForecastModule {}
