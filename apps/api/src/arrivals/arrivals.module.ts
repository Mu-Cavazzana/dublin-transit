import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { ArrivalsController } from './arrivals.controller';
import { ArrivalsService } from './arrivals.service';

@Module({
  imports: [RealtimeModule],
  controllers: [ArrivalsController],
  providers: [ArrivalsService],
})
export class ArrivalsModule {}
