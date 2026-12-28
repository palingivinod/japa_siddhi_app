import mysql from '../../database/mysql';
import {resolveRewardOrderPrefix} from './rewardOrderPrefix';

/**
 * Admin-editable order ID prefixes for Seva Hub items.
 * Changing a prefix only affects new orders.
 */

export type SevaOrderPrefixItem = {
  key: string;
  name: string;
  group: string;
  prefix: string;
  defaultPrefix: string;
  /** Yantra items may be left empty to use the Yantras prefix. */
  inheritsFrom?: string;
};

const FIXED: Array<{kind: string; name: string; prefix: string}> = [
  {kind: 'BANA_LINGAM', name: 'Baanalingam', prefix: 'BL'},
  {kind: 'RAMAKOTI_BOOKS', name: 'Ramakoti Books', prefix: 'RK'},
  {kind: 'HOMA_BHASMA', name: 'Homa Bhasmam', prefix: 'HB'},
  {kind: 'BIRAVA_PENDANT', name: 'Bhirava Pendant', prefix: 'BP'},
  {kind: 'SHIVAKOTI_BOOKS', name: 'Siva Koti Books', prefix: 'SK'},
  {kind: 'GOU_MAYA_BHASMA', name: 'Pooja Bhasmam', prefix: 'PB'},
  {kind: 'YANTRAS', name: 'Yantras', prefix: 'YT'},
  {kind: 'TEMPLE_PRATHISTA_YANTRA', name: 'Temple Prathista Yantras', prefix: 'TPY'},
];

/** Prefixes that existing order screens and filters already recognise. */
const RESERVED = [
  ...FIXED.map(item => item.prefix),
  'GM', 'SV', 'NH', 'AD', 'RW', 'RM', 'TM', 'PM', 'SW', 'KM', 'SM', 'GA', 'YA', 'MS', 'MSC',
];

const STOP_WORDS = new Set(['SRI', 'SHRI', 'SREE', 'THE', 'OF', 'AND', 'A', 'AN']);

let tableReady = false;

const ensureTable = async () => {
  if (tableReady) {
    return;
  }
  await mysql.query(`
    CREATE TABLE IF NOT EXISTS seva_order_prefixes (
      id VARCHAR(120) PRIMARY KEY,
      prefix VARCHAR(8) NOT NULL,
      updated_at VARCHAR(40) NOT NULL
    )
  `);
  tableReady = true;
};

const badRequest = (message: string) => {
  const error: any = new Error(message);
  error.statusCode = 400;
  return error;
};

const overlaps = (a: string, b: string) =>
  Boolean(a && b) && (a.startsWith(b) || b.startsWith(a));

const readStored = async (): Promise<Map<string, string>> => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `SELECT id AS itemKey, prefix FROM seva_order_prefixes`,
  );
  return new Map(
    (rows || []).map(row => [String(row.itemKey), String(row.prefix || '')]),
  );
};

const writeStored = async (key: string, prefix: string) => {
  await ensureTable();
  const now = new Date().toISOString();
  const existing = await mysql.query<any[]>(
    `SELECT id AS itemKey FROM seva_order_prefixes WHERE id = ? LIMIT 1`,
    [key],
  );
  if (existing?.[0]) {
    await mysql.query(
      `UPDATE seva_order_prefixes SET prefix = ?, updated_at = ? WHERE id = ?`,
      [prefix, now, key],
    );
    return;
  }
  await mysql.query(
    `INSERT INTO seva_order_prefixes (id, prefix, updated_at) VALUES (?, ?, ?)`,
    [key, prefix, now],
  );
};

const rewardPrefixes = async (): Promise<Array<{prefix: string; name: string}>> => {
  try {
    const rows = await mysql.query<any[]>(
      `SELECT name, IFNULL(order_prefix, '') AS orderPrefix FROM challenge_rewards`,
    );
    return (rows || []).map(row => ({
      prefix: resolveRewardOrderPrefix({
        name: row.name,
        orderPrefix: row.orderPrefix,
      }),
      name: String(row.name || 'Reward'),
    }));
  } catch {
    return [];
  }
};

const isBlocked = (code: string, taken: string[]) =>
  code.includes('RK') ||
  code.includes('BP') ||
  [...RESERVED, ...taken].some(other => overlaps(code, other));

const knownBookPrefix = (title: string, group = ''): string => {
  const lower = title.toLowerCase();
  const isBook =
    /s+h?a+h?a+s+h?r|సహస్ర|सहस्र/.test(lower) || /lekhana|grandh/i.test(group);
  if (!isBook) {
    return '';
  }
  if (/lali?t|లలిత|ललित/.test(lower)) {
    return 'LS';
  }
  if (/vi[s]?h?nu|విష్ణు|विष्णु/.test(lower)) {
    return 'VS';
  }
  return '';
};

const derivePrefix = (title: string, taken: string[]): string => {
  const words = title
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(word => word && !STOP_WORDS.has(word));
  const compact = words.join('') || 'SEVA';
  const candidates: string[] = [];
  if (words.length >= 2) {
    candidates.push(words[0][0] + words[1][0]);
  }
  if (words.length >= 3) {
    candidates.push(words[0][0] + words[1][0] + words[2][0]);
  }
  candidates.push(compact.slice(0, 2), compact.slice(0, 3));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of letters) {
    for (const b of letters) {
      candidates.push(`${compact[0]}${a}${b}`);
    }
  }
  for (const a of letters) {
    for (const b of letters) {
      candidates.push(`${a}${b}`);
    }
  }
  return (
    candidates.find(code => /^[A-Z]{2,3}$/.test(code) && !isBlocked(code, taken)) ||
    'SV'
  );
};

export const listSevaOrderPrefixes = async (): Promise<SevaOrderPrefixItem[]> => {
  const stored = await readStored();
  const {listSevaHubCategories, listSevaHubProducts} = await import(
    '../admin/sevaHubCategories.service'
  );
  const {listYantraProducts} = await import('../admin/yantraProducts.service');

  const items: SevaOrderPrefixItem[] = FIXED.map(item => ({
    key: `fixed:${item.kind}`,
    name: item.name,
    group: 'Seva items',
    prefix: stored.get(`fixed:${item.kind}`) || item.prefix,
    defaultPrefix: item.prefix,
  }));

  const yantras = await listYantraProducts();
  for (const yantra of yantras) {
    const key = `yantra:${yantra.id}`;
    items.push({
      key,
      name: yantra.title,
      group: 'Yantra items',
      prefix: stored.get(key) || '',
      defaultPrefix: '',
      inheritsFrom: 'fixed:YANTRAS',
    });
  }

  const hub: Array<{key: string; name: string; group: string}> = [];
  for (const category of await listSevaHubCategories()) {
    const products = await listSevaHubProducts(category.id);
    if (!products.length) {
      hub.push({key: `hubcat:${category.id}`, name: category.name, group: category.name});
      continue;
    }
    for (const product of products) {
      hub.push({key: `hubprod:${product.id}`, name: product.title, group: category.name});
    }
  }

  const taken = [
    ...(await rewardPrefixes()).map(row => row.prefix),
    ...items.map(item => item.prefix),
    ...hub.map(item => stored.get(item.key) || ''),
  ].filter(Boolean);

  // Assign the known books first so generated codes never take LS or VS.
  const ordered = [...hub].sort(
    (a, b) =>
      Number(Boolean(knownBookPrefix(b.name, b.group))) -
      Number(Boolean(knownBookPrefix(a.name, a.group))),
  );
  const resolved = new Map<string, string>();
  for (const item of ordered) {
    const saved = stored.get(item.key);
    if (saved) {
      resolved.set(item.key, saved);
      continue;
    }
    const known = knownBookPrefix(item.name, item.group);
    const code = known && !isBlocked(known, taken) ? known : derivePrefix(item.name, taken);
    taken.push(code);
    resolved.set(item.key, code);
    try {
      await writeStored(item.key, code);
    } catch {
      // Another request may have stored it at the same moment.
    }
  }

  for (const item of hub) {
    const prefix = resolved.get(item.key) || 'SV';
    items.push({
      ...item,
      prefix,
      defaultPrefix: knownBookPrefix(item.name, item.group) || prefix,
    });
  }
  return items;
};

export const updateSevaOrderPrefix = async (
  key: string,
  raw: unknown,
): Promise<SevaOrderPrefixItem> => {
  const items = await listSevaOrderPrefixes();
  const item = items.find(row => row.key === key);
  if (!item) {
    throw badRequest('That seva item was not found.');
  }
  const code = String(raw ?? '').trim().toUpperCase();

  if (!code && item.inheritsFrom) {
    await writeStored(key, '');
    return {...item, prefix: ''};
  }
  if (!/^[A-Z]{2,3}$/.test(code)) {
    throw badRequest('Order ID must be 2 or 3 letters (A–Z).');
  }
  if (code === item.prefix) {
    return item;
  }

  const isOwnDefault = key.startsWith('fixed:') && code === item.defaultPrefix;
  if (!isOwnDefault) {
    if (code.includes('RK') || code.includes('BP')) {
      throw badRequest(`${code} clashes with an existing order ID. Choose another.`);
    }
    const reserved = RESERVED.find(other => overlaps(code, other));
    if (reserved) {
      throw badRequest(`${code} clashes with the existing order ID ${reserved}. Choose another.`);
    }
    const reward = (await rewardPrefixes()).find(row => overlaps(code, row.prefix));
    if (reward) {
      throw badRequest(`${code} is already used by the reward "${reward.name}". Choose another.`);
    }
  }
  const other = items.find(row => row.key !== key && overlaps(code, row.prefix));
  if (other) {
    throw badRequest(`${code} is already used by "${other.name}". Choose another.`);
  }

  await writeStored(key, code);
  return {...item, prefix: code};
};

/** Seva item already using this prefix, so rewards cannot take it. */
export const findSevaPrefixConflict = async (
  prefix: string,
): Promise<{id: string; name: string} | null> => {
  const code = String(prefix || '').toUpperCase();
  if (!code || code === 'BL') {
    return null;
  }
  const stored = await readStored();
  for (const [key, value] of stored) {
    if (value && overlaps(code, value)) {
      const items = await listSevaOrderPrefixes();
      const item = items.find(row => row.key === key);
      if (item) {
        return {id: key, name: item.name};
      }
    }
  }
  return null;
};

/** Prefix for a new seva order. Falls back to the legacy prefix on any error. */
export const resolveSevaOrderPrefix = async (input: {
  kind: string;
  fallback?: string;
  yantraId?: string;
  categoryId?: string;
  productId?: string;
}): Promise<string | undefined> => {
  const {kind, fallback} = input;
  try {
    if (kind === 'SEVA_HUB') {
      const key = input.productId
        ? `hubprod:${input.productId}`
        : `hubcat:${input.categoryId || ''}`;
      const saved = (await readStored()).get(key);
      if (saved) {
        return saved;
      }
      const items = await listSevaOrderPrefixes();
      return items.find(row => row.key === key)?.prefix || fallback;
    }
    if (!FIXED.some(item => item.kind === kind)) {
      return fallback;
    }
    const stored = await readStored();
    if (kind === 'YANTRAS' && input.yantraId) {
      const own = stored.get(`yantra:${input.yantraId}`);
      if (own) {
        return own;
      }
    }
    return stored.get(`fixed:${kind}`) || fallback;
  } catch (error) {
    console.warn('[sevaOrderPrefix] using default prefix', error);
    return fallback;
  }
};
