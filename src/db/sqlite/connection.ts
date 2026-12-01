import { INITIAL_SCHEMA, MIGRATIONS, SCHEMA_VERSION } from './schema';

export type SqlValue = string | number | null;
export interface SqlConnection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: SqlValue[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, ...params: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: SqlValue[]): Promise<T[]>;
}

/** All reads and writes share this queue; no query can leak into another transaction. */
export class LocalDatabase {
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private tail: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly connection: SqlConnection,
    readonly userId: string,
  ) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    return result;
  }

  read<T>(task: (db: SqlConnection) => Promise<T>): Promise<T> {
    return this.enqueue(() => task(this.connection));
  }

  write<T>(task: (db: SqlConnection) => Promise<T>, notify = true): Promise<T> {
    return this.enqueue(async () => {
      await this.connection.execAsync('BEGIN IMMEDIATE');
      try {
        const result = await task(this.connection);
        await this.connection.execAsync('COMMIT');
        if (notify) for (const listener of this.listeners) {
          try { listener(); } catch { /* Observers cannot undo a committed save. */ }
        }
        return result;
      } catch (error) {
        await this.connection.execAsync('ROLLBACK');
        throw error;
      }
    });
  }

  async initialize(): Promise<void> {
    // Foreign keys stay off until migrations finish: rebuilding a parent table
    // (SQLite's only way to change a CHECK constraint) needs them disabled, and
    // the pragma cannot change inside a transaction.
    await this.read((db) =>
      db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;'),
    );
    await this.write(async (db) => {
      const version =
        (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))
          ?.user_version ?? 0;
      if (version > SCHEMA_VERSION) {
        throw new Error('This database requires a newer version of the app.');
      }
      if (!version) {
        await db.execAsync(INITIAL_SCHEMA);
        await db.runAsync('INSERT INTO local_account(user_id) VALUES (?)', this.userId);
      } else {
        for (let next = version + 1; next <= SCHEMA_VERSION; next++) {
          await db.execAsync(MIGRATIONS[next]);
        }
        const broken = await db.getAllAsync('PRAGMA foreign_key_check');
        if (broken.length) throw new Error('Database upgrade failed an integrity check');
      }
      await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    }, false);
    await this.read((db) => db.execAsync('PRAGMA foreign_keys = ON'));
    await this.read(async (db) => {
      const account = await db.getFirstAsync<{ user_id: string }>(
        'SELECT user_id FROM local_account',
      );
      if (account?.user_id !== this.userId) throw new Error('Account mismatch');
    });
  }
}
