import { Module } from '@nestjs/common';
import { LuasForecastModule } from '../luas/luas-forecast.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { AlertPredictor } from './alert-predictor.service';
import { AlertWorkerService } from './alert-worker.service';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';
import { PushKeysService } from './push-keys.service';
import { PushClient } from './push.client';

@Module({
  imports: [RealtimeModule, LuasForecastModule],
  controllers: [AlertsController],
  providers: [AlertsService, AlertPredictor, AlertWorkerService, PushClient, PushKeysService],
})
export class AlertsModule {}
