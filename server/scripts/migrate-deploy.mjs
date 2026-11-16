import 'dotenv/config';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { migrationDatabaseUrl } from './migration-url.mjs';
const require = createRequire(import.meta.url);
try {
  const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    stdio: 'inherit', env: { ...process.env, DATABASE_URL: migrationDatabaseUrl(process.env) },
  });
  if (result.error) throw new Error('Could not start Prisma Migrate');
  process.exitCode = result.status ?? 1;
} catch {
  console.error('Migration failed. Check the PostgreSQL migration connection configuration.');
  process.exitCode = 1;
}
