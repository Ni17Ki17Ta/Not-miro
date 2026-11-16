import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrationDatabaseUrl } from './migration-url.mjs';
test('Neon migrations bypass the pooler without mutating application environment', () => {
  const env = { DATABASE_URL: 'postgresql://test:test@ep-example-pooler.c-7.eu-central-1.aws.neon.tech/neondb?sslmode=require&pgbouncer=true' };
  const result = new URL(migrationDatabaseUrl(env));
  assert.equal(result.hostname, 'ep-example.c-7.eu-central-1.aws.neon.tech');
  assert.equal(result.pathname, '/neondb'); assert.equal(result.searchParams.get('sslmode'), 'require');
  assert.equal(result.searchParams.has('pgbouncer'), false); assert.match(env.DATABASE_URL, /-pooler/);
});
test('explicit migration URL wins and unrelated PostgreSQL hosts remain unchanged', () => {
  assert.equal(migrationDatabaseUrl({DATABASE_URL:'postgresql://localhost/app'}), 'postgresql://localhost/app');
  assert.equal(migrationDatabaseUrl({DATABASE_URL:'postgresql://localhost/app',DATABASE_URL_UNPOOLED:'postgresql://direct.example/migrate'}), 'postgresql://direct.example/migrate');
  assert.throws(() => migrationDatabaseUrl({})); assert.throws(() => migrationDatabaseUrl({DATABASE_URL:'file:./dev.db'}));
});
