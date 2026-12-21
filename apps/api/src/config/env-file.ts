import { resolve } from 'node:path';

/** The .env file lives at the repository root, shared with docker-compose.yml. */
export const ENV_FILE = resolve(__dirname, '../../../../.env');
