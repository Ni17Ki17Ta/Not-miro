// Prisma Migrate uses session-level advisory locks. Neon transaction pooling
// cannot preserve these; only the migration subprocess uses the direct URL.
export function migrationDatabaseUrl(environment) {
  const raw = environment.DATABASE_URL_UNPOOLED || environment.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is required');
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Migrations require PostgreSQL');
  if (url.hostname.endsWith('.neon.tech')) {
    url.hostname = url.hostname.replace(/-pooler(?=\.)/, '');
    url.searchParams.delete('pgbouncer');
  }
  return url.toString();
}
