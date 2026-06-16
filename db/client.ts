import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';
import * as schema from './schema';

export const DATABASE_NAME = 'deadline.db';

// enableChangeListener lets us react to writes (e.g. via useDrizzleStudio / live queries).
export const sqliteDb = openDatabaseSync(DATABASE_NAME, { enableChangeListener: true });

// SQLite ships with FK enforcement OFF; turn it on so ON DELETE CASCADE works for attachments.
sqliteDb.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(sqliteDb, { schema });
export type DB = typeof db;
