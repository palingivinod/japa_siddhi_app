import sqliteEngine from './sqliteEngine';
import postgresEngine from './postgresEngine';
import mysqlPool from './pool';
import environment from '../config/environment';

type EngineName = 'postgres' | 'mysql' | 'sqlite';

/**
 * Production must never fall back to the local SQLite file: it is empty and
 * temporary on Render, so reads show zeros and saves are lost.
 */
const isProduction = () =>
  environment.NODE_ENV === 'production' ||
  Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);

const POSTGRES_RETRY_DELAYS_MS = [3_000, 6_000, 10_000, 15_000];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const stopInstance = (reason: string, error: unknown): never => {
  console.error(`FATAL: ${reason}. Stopping so the host restarts this instance.`, error);
  process.exit(1);
};

class DatabaseFacade {
  private engine: EngineName | null = null;
  private ready: Promise<EngineName> | null = null;

  getEngineName(): EngineName | null {
    return this.engine;
  }

  private async resolveEngine(): Promise<EngineName> {
    if (this.engine) {
      return this.engine;
    }
    if (!this.ready) {
      this.ready = this.detectEngine();
    }
    this.engine = await this.ready;
    return this.engine;
  }

  private async initPostgresWithRetry(): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await postgresEngine.init();
        return;
      } catch (error) {
        const delay = POSTGRES_RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          throw error;
        }
        console.warn(
          `PostgreSQL not reachable (attempt ${attempt + 1}). Retrying in ${delay / 1000}s.`,
          error,
        );
        await sleep(delay);
      }
    }
  }

  private async detectEngine(): Promise<EngineName> {
    const requested = String(environment.DB_ENGINE || '').trim().toLowerCase();
    const wantsPostgres =
      requested === 'postgres' ||
      requested === 'postgresql' ||
      requested === 'pg' ||
      Boolean(environment.DATABASE_URL);

    if (isProduction() && requested !== 'sqlite') {
      if (requested === 'mysql' && !wantsPostgres) {
        try {
          await mysqlPool.query('SELECT 1');
        } catch (error) {
          return stopInstance('MySQL could not be reached in production', error);
        }
        console.log('Database engine: MySQL');
        return 'mysql';
      }
      if (!wantsPostgres) {
        return stopInstance('DATABASE_URL is not set in production', null);
      }
      try {
        await this.initPostgresWithRetry();
      } catch (error) {
        return stopInstance('PostgreSQL could not be reached in production', error);
      }
      console.log('Database engine: PostgreSQL');
      return 'postgres';
    }

    if (wantsPostgres) {
      try {
        await postgresEngine.init();
        console.log('Database engine: PostgreSQL');
        return 'postgres';
      } catch (error) {
        console.warn(
          'PostgreSQL is not available. Falling back to SQLite.',
          error,
        );
        await sqliteEngine.init();
        console.log('Database engine: SQLite');
        return 'sqlite';
      }
    }

    if (requested === 'sqlite') {
      await sqliteEngine.init();
      console.log('Database engine: SQLite');
      return 'sqlite';
    }

    try {
      await mysqlPool.query('SELECT 1');
      console.log('Database engine: MySQL');
      return 'mysql';
    } catch (error) {
      console.warn(
        'MySQL is not available. Using the local SQLite database instead.',
      );
      await sqliteEngine.init();
      console.log('Database engine: SQLite');
      return 'sqlite';
    }
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<T> {
    const engine = await this.resolveEngine();

    if (engine === 'postgres') {
      return postgresEngine.query<T>(sql, params);
    }

    if (engine === 'mysql') {
      const [rows] = await mysqlPool.execute(sql, params);
      return rows as T;
    }

    return sqliteEngine.query<T>(sql, params);
  }

  /** Login, OTP, and account lookup use reserved connections. */
  async queryAuth<T = any>(sql: string, params: any[] = []): Promise<T> {
    const engine = await this.resolveEngine();

    if (engine === 'postgres') {
      return postgresEngine.queryAuth<T>(sql, params);
    }

    if (engine === 'mysql') {
      const [rows] = await mysqlPool.execute(sql, params);
      return rows as T;
    }

    return sqliteEngine.query<T>(sql, params);
  }

  async transaction(callback: any) {
    const engine = await this.resolveEngine();

    if (engine === 'postgres') {
      return postgresEngine.transaction(callback);
    }

    if (engine === 'sqlite') {
      return callback({
        query: (sql: string, params: any[] = []) => this.query(sql, params),
      });
    }

    const connection = await mysqlPool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await callback(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export default new DatabaseFacade();
