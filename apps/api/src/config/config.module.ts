import { ConfigModule } from '@nestjs/config';
import { ENV_FILE } from './env-file';
import { validateEnv } from './env.validation';

/** The checked environment variables, for the API and the command line tools. */
export const loadConfig = () =>
  ConfigModule.forRoot({ isGlobal: true, envFilePath: [ENV_FILE], validate: validateEnv });
