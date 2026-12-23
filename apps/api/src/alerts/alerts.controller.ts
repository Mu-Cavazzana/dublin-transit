import type { Alert, AlertKey, NewAlert } from '@dublin-transit/contract';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { bodyPipe } from '../common/body.pipe';
import { AlertsService } from './alerts.service';
import { newAlertSchema } from './new-alert';
import { PushKeysService } from './push-keys.service';

/** "Time to leave" alerts. There are no accounts: whoever knows the id of an alert can cancel it. */
@Controller('alerts')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly keys: PushKeysService,
  ) {}

  /** The key that a browser needs to subscribe to the notifications of this server. */
  @Get('key')
  async getKey(): Promise<AlertKey> {
    const { publicKey } = await this.keys.get();
    return { publicKey };
  }

  /** Asks for a notification when it is time to leave for a bus or a tram. */
  @Post()
  create(@Body({ schema: newAlertSchema, pipes: [bodyPipe] }) alert: NewAlert): Promise<Alert> {
    return this.alerts.create(alert);
  }

  /** When the bus or tram of an alert arrives now. A page needs it to tell its tram from the others. */
  @Get(':id')
  find(@Param('id', ParseUUIDPipe) id: string): Promise<Alert> {
    return this.alerts.find(id);
  }

  /** Cancels an alert. It may be over already, and then there is nothing to do. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.alerts.cancel(id);
  }
}
