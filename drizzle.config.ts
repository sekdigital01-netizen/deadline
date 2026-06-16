import type { Config } from 'drizzle-kit';

// drizzle-kit reads this to generate SQL migrations from db/schema.ts.
// The `expo` driver makes generate also emit db/migrations/migrations.js,
// which the runtime migrator (useMigrations) consumes on app start.
export default {
  schema: './db/schema.ts',
  out: './db/migrations',
  dialect: 'sqlite',
  driver: 'expo',
} satisfies Config;
