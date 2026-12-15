import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// The .env file lives at the repository root, shared with docker-compose.yml.
config({ path: '../../.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Read with process.env instead of env() so `prisma generate` (run on npm install)
    // works before a .env file exists. Commands that touch the database still need it.
    url: process.env.DATABASE_URL,
  },
});
