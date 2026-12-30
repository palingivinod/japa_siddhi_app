import type {PoolClient} from 'pg';
import type {PoolConnection} from 'mysql2/promise';

import mysql from './mysql';
import mysqlPool from './pool';
import postgresEngine from './postgresEngine';

/**
 * One API instance holds this lock and runs the minute notification and
 * reminder checks. Other instances skip those checks until the lock is free.
 */
const LOCK_KEY_1 = 87421;
const LOCK_KEY_2 = 1;
const MYSQL_LOCK = 'japa_minute_schedulers';
const RETRY_MS = 15_000;

let leader = false;
let deciding = false;
let retryTimer: NodeJS.Timeout | null = null;
let pgClient: PoolClient | null = null;
let mysqlConn: PoolConnection | null = null;

export const isMinuteSchedulerLeader = () => leader;

const releaseHold = () => {
  leader = false;
  if (pgClient) {
    const client = pgClient;
    pgClient = null;
    client.release();
  }
  if (mysqlConn) {
    const conn = mysqlConn;
    mysqlConn = null;
    conn.release();
  }
};

const holdStillAlive = async () => {
  if (pgClient) {
    await pgClient.query('SELECT 1');
    return true;
  }
  if (mysqlConn) {
    await mysqlConn.query('SELECT 1');
    return true;
  }
  return false;
};

const tryPostgres = async () => {
  await postgresEngine.init();
  const pool = postgresEngine.getPool();
  if (!pool) {
    return;
  }
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT pg_try_advisory_lock($1, $2) AS locked',
      [LOCK_KEY_1, LOCK_KEY_2],
    );
    if (result.rows?.[0]?.locked) {
      pgClient = client;
      leader = true;
      console.log(
        '[scheduler] This instance runs the minute notification and reminder checks',
      );
      return;
    }
    client.release();
  } catch (error) {
    client.release();
    throw error;
  }
};

const tryMysql = async () => {
  const conn = await mysqlPool.getConnection();
  try {
    const [rows] = await conn.query('SELECT GET_LOCK(?, 0) AS locked', [
      MYSQL_LOCK,
    ]);
    const locked = Number((rows as any)?.[0]?.locked) === 1;
    if (locked) {
      mysqlConn = conn;
      leader = true;
      console.log(
        '[scheduler] This instance runs the minute notification and reminder checks',
      );
      return;
    }
    conn.release();
  } catch (error) {
    conn.release();
    throw error;
  }
};

const decide = async () => {
  if (deciding) {
    return;
  }
  deciding = true;
  try {
    if (leader && (await holdStillAlive().catch(() => false))) {
      return;
    }
    if (leader || pgClient || mysqlConn) {
      releaseHold();
    }

    // Resolve the engine before choosing a lock.
    await mysql.query('SELECT 1');
    const engine = mysql.getEngineName();
    if (engine === 'postgres') {
      await tryPostgres();
      return;
    }
    if (engine === 'mysql') {
      await tryMysql();
      return;
    }

    // Local SQLite is one process, so this instance is the only checker.
    if (!leader) {
      leader = true;
      console.log(
        '[scheduler] This instance runs the minute notification and reminder checks',
      );
    }
  } catch (error) {
    releaseHold();
    console.warn('[scheduler] Minute-check leadership failed:', error);
  } finally {
    deciding = false;
  }
};

export const startMinuteSchedulerLeader = async () => {
  await decide();
  if (!retryTimer) {
    retryTimer = setInterval(() => {
      decide().catch(() => undefined);
    }, RETRY_MS);
    if (typeof retryTimer.unref === 'function') {
      retryTimer.unref();
    }
  }
};
