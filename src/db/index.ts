/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _drizzleDb: NodePgDatabase<typeof schema> | undefined;
}

function resolveSslConfig(): boolean | { rejectUnauthorized: boolean } | undefined {
  const mode = (process.env.SQL_SSL || process.env.PGSSLMODE || '').trim().toLowerCase();
  if (!mode || mode === 'disable' || mode === 'false' || mode === '0') {
    return undefined;
  }
  if (mode === 'no-verify') {
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const ssl = resolveSslConfig();
    const parsedPort = Number(process.env.SQL_PORT || 5432);
    const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 5432;
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      port,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ...(ssl ? { ssl } : {}),
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export function getDb(): NodePgDatabase<typeof schema> {
  if (!global._drizzleDb) {
    global._drizzleDb = drizzle(createPool(), { schema });
  }
  return global._drizzleDb;
}

// Lazy proxy avoids opening a Postgres pool on serverless cold starts when SQL routes are unused.
export const db: NodePgDatabase<typeof schema> = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
