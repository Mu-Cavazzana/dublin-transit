import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // The .env file lives at the repository root, shared with docker-compose.yml.
      envFilePath: [resolve(__dirname, '../../../.env')],
      validate: validateEnv,
    }),
  ],
})
export class AppModule {}
