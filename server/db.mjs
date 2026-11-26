import { readFile } from 'node:fs/promises';

export async function openDatabase({ url, directory } = {}) {
  let database;
  if (url) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: url });
    database = {
      query: (sql, values) => pool.query(sql, values),
      async transaction(work) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await work(client);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const client = await PGlite.create(directory);
    database = {
      query: (sql, values) => client.query(sql, values),
      transaction: (work) => client.transaction(work),
      close: () => client.close(),
    };
  }
  try {
    const migration = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await database.transaction(async (tx) => {
      if (url) await tx.query('SELECT pg_advisory_xact_lock(640221)');
      for (const statement of migration.split(';').filter((part) => part.trim())) {
        await tx.query(statement);
      }
    });
    return database;
  } catch (error) {
    await database.close();
    throw error;
  }
}
