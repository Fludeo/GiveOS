import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { PGlite } from '@electric-sql/pglite';

import * as schema from './schema';

export type AppDb = PgDatabase<any, typeof schema, any>;

const globalForDb = globalThis as unknown as {
	_db?: AppDb;
	_pgliteClient?: PGlite;
	_txStorage?: AsyncLocalStorage<AppDb>;
};

const txStorage = (globalForDb._txStorage ??= new AsyncLocalStorage<AppDb>());

/**
 * Devuelve la transacción SQL activa si estamos dentro de `runInTransaction()`,
 * o la instancia base de DB en caso contrario.
 */
export function getActiveDb(fallbackDb?: AppDb): AppDb {
	return txStorage.getStore() ?? fallbackDb ?? getDb();
}

/**
 * Ejecuta `fn` dentro de una transacción SQL atómica.
 * Si ya hay una transacción activa en el mismo flujo async (ej: `createOrder` -> `produceItemBatch`),
 * la reutiliza automáticamente para que toda la operación haga commit o rollback junta.
 */
export async function runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
	if (txStorage.getStore()) {
		return fn();
	}
	const db = getDb();
	return db.transaction(async (tx) => {
		return txStorage.run(tx as unknown as AppDb, fn);
	});
}

export function getPgliteClient(): PGlite | null {
	return globalForDb._pgliteClient ?? null;
}

export function getDb(): AppDb {
	if (!globalForDb._db) {
		let dbUrl = process.env.DATABASE_URL;
		if (!dbUrl && fs.existsSync('./.env')) {
			const match = fs.readFileSync('./.env', 'utf8').match(/^DATABASE_URL=(.+)$/m);
			if (match) dbUrl = match[1].trim();
		}

		const usePglite = process.env.USE_PGLITE === 'true' || !dbUrl;

		if (usePglite) {
			const dataDir = process.env.PGLITE_DATA_DIR || './.pglite_data';
			if (!globalForDb._pgliteClient) {
				globalForDb._pgliteClient = new PGlite(dataDir);
			}
			globalForDb._db = drizzlePglite(globalForDb._pgliteClient, { schema });
		} else {
			if (!dbUrl || (!dbUrl.startsWith('postgres://') && !dbUrl.startsWith('postgresql://'))) {
				throw new Error(
					'[db] DATABASE_URL is required in non-development environments. PGlite is only allowed in local development.'
				);
			}

			const client = postgres(dbUrl, {
				max: 10,
				idle_timeout: 20,
				connect_timeout: 10
			});
			globalForDb._db = drizzlePostgres(client, { schema });
		}
	}
	return globalForDb._db;
}
