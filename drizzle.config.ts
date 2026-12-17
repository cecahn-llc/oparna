import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs outside Next, so it doesn't get .env for free.
// `npm run db:*` passes --env-file=.env; this default keeps a bare `npx drizzle-kit` working.
const url = process.env.DATABASE_URL?.trim() || './oparna.db';

export default defineConfig({
  schema: './db/schema.ts',
  out: './db/migrations',
  dialect: 'sqlite',
  dbCredentials: { url },
});
