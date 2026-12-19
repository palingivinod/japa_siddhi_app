import mysql from '../../database/mysql';

/**
 * Admin-created Seva Hub top-level categories (beyond the fixed offerings).
 * Each category can have subcategory products (picture / title / description / stock),
 * same pattern as Yantras.
 */

export type SevaHubLangFields = {
  title?: string;
  description?: string;
};

export type SevaHubCategory = {
  id: string;
  key: string;
  name: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  showInOrderFilters: boolean;
  displayOrder: number;
  translations: Record<string, SevaHubLangFields>;
  createdAt: string;
  updatedAt: string;
};

export type SevaHubProduct = {
  id: string;
  categoryId: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  showInOrderFilters: boolean;
  displayOrder: number;
  /** Absolute completed japas required to order. 0 = unlocked for everyone. */
  japaUnlockCount: number;
  shippedNotifyTitle: string;
  shippedNotifyMessage: string;
  shippedNotifyImageUrl: string;
  shippedNotifyVideoUrl: string;
  translations: Record<string, SevaHubLangFields>;
  createdAt: string;
  updatedAt: string;
};

let tablesReady = false;

const str = (value: unknown) => String(value ?? '').trim();

const parseTranslations = (
  raw: unknown,
): Record<string, SevaHubLangFields> => {
  if (!raw) {
    return {};
  }
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, SevaHubLangFields>;
  }
  try {
    const parsed = JSON.parse(String(raw));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, SevaHubLangFields>)
      : {};
  } catch {
    return {};
  }
};

const cleanTranslations = (
  raw: unknown,
): Record<string, SevaHubLangFields> => {
  const source = parseTranslations(raw);
  const out: Record<string, SevaHubLangFields> = {};
  Object.keys(source).forEach(code => {
    const lang = String(code || '')
      .toLowerCase()
      .slice(0, 2);
    if (!lang) {
      return;
    }
    const fields = source[code] || {};
    const title = str(fields.title).slice(0, 255);
    const description = str(fields.description).slice(0, 4000);
    if (!title && !description) {
      return;
    }
    out[lang] = {title, description};
  });
  return out;
};

const slugifyKey = (name: string) => {
  const base = str(name)
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `Hub_${base || 'Item'}`;
};

const ensureTables = async () => {
  if (tablesReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_hub_categories (
        id VARCHAR(40) PRIMARY KEY,
        category_key VARCHAR(64) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        image_url TEXT NULL,
        in_stock TINYINT(1) NOT NULL DEFAULT 1,
        display_order INT NOT NULL DEFAULT 100,
        translations TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      )
    `);
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_hub_products (
        id VARCHAR(40) PRIMARY KEY,
        category_id VARCHAR(40) NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        image_url TEXT NULL,
        in_stock TINYINT(1) NOT NULL DEFAULT 1,
        display_order INT NOT NULL DEFAULT 100,
        translations TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_seva_hub_products_category (category_id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_hub_categories (
        id TEXT PRIMARY KEY,
        category_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT,
        image_url TEXT,
        in_stock INTEGER NOT NULL DEFAULT 1,
        display_order INTEGER NOT NULL DEFAULT 100,
        translations TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_hub_products (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        image_url TEXT,
        in_stock INTEGER NOT NULL DEFAULT 1,
        display_order INTEGER NOT NULL DEFAULT 100,
        translations TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE seva_hub_categories ADD COLUMN image_url TEXT NULL`
        : `ALTER TABLE seva_hub_categories ADD COLUMN image_url TEXT`,
    );
  } catch {
    // column already exists
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE seva_hub_products ADD COLUMN japa_unlock_count INT NOT NULL DEFAULT 0`
        : `ALTER TABLE seva_hub_products ADD COLUMN japa_unlock_count INTEGER NOT NULL DEFAULT 0`,
    );
  } catch {
    // column already exists
  }
  for (const col of [
    'shipped_notify_title',
    'shipped_notify_message',
    'shipped_notify_image_url',
    'shipped_notify_video_url',
  ]) {
    try {
      await mysql.query(
        engine === 'mysql'
          ? `ALTER TABLE seva_hub_products ADD COLUMN ${col} TEXT NULL`
          : `ALTER TABLE seva_hub_products ADD COLUMN ${col} TEXT`,
      );
    } catch {
      // column already exists
    }
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE seva_hub_categories ADD COLUMN show_in_order_filters TINYINT(1) NOT NULL DEFAULT 1`
        : `ALTER TABLE seva_hub_categories ADD COLUMN show_in_order_filters INTEGER NOT NULL DEFAULT 1`,
    );
  } catch {
    // column already exists
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE seva_hub_products ADD COLUMN show_in_order_filters TINYINT(1) NOT NULL DEFAULT 1`
        : `ALTER TABLE seva_hub_products ADD COLUMN show_in_order_filters INTEGER NOT NULL DEFAULT 1`,
    );
  } catch {
    // column already exists
  }
  tablesReady = true;
};

const parseUnlockCount = (raw: unknown): number => {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(n, 100000000);
};

const toCategory = (row: any): SevaHubCategory => {
  const translations = parseTranslations(row.translations);
  const name = str(row.name);
  const description = str(row.description);
  if (!translations.en && (name || description)) {
    translations.en = {title: name, description};
  }
  return {
    id: String(row.id),
    key: str(row.categoryKey || row.category_key),
    name,
    description,
    imageUrl: str(row.imageUrl),
    inStock: Number(row.inStock) !== 0 && row.inStock !== false,
    showInOrderFilters:
      row.showInOrderFilters === undefined || row.showInOrderFilters === null
        ? true
        : Number(row.showInOrderFilters) !== 0 && row.showInOrderFilters !== false,
    displayOrder: Number(row.displayOrder) || 100,
    translations,
    createdAt: str(row.createdAt),
    updatedAt: str(row.updatedAt),
  };
};

const toProduct = (row: any): SevaHubProduct => {
  const translations = parseTranslations(row.translations);
  const title = str(row.title);
  const description = str(row.description);
  if (!translations.en && (title || description)) {
    translations.en = {title, description};
  }
  return {
    id: String(row.id),
    categoryId: str(row.categoryId),
    title,
    description,
    imageUrl: str(row.imageUrl),
    inStock: Number(row.inStock) !== 0 && row.inStock !== false,
    showInOrderFilters:
      row.showInOrderFilters === undefined || row.showInOrderFilters === null
        ? true
        : Number(row.showInOrderFilters) !== 0 && row.showInOrderFilters !== false,
    displayOrder: Number(row.displayOrder) || 100,
    japaUnlockCount: parseUnlockCount(row.japaUnlockCount),
    shippedNotifyTitle: str(row.shippedNotifyTitle),
    shippedNotifyMessage: str(row.shippedNotifyMessage),
    shippedNotifyImageUrl: str(row.shippedNotifyImageUrl),
    shippedNotifyVideoUrl: str(row.shippedNotifyVideoUrl),
    translations,
    createdAt: str(row.createdAt),
    updatedAt: str(row.updatedAt),
  };
};

const CATEGORY_SELECT = `
  id, category_key AS categoryKey, name, description,
  image_url AS imageUrl, in_stock AS inStock,
  COALESCE(show_in_order_filters, 1) AS showInOrderFilters,
  display_order AS displayOrder,
  translations, created_at AS createdAt, updated_at AS updatedAt
`;

const PRODUCT_SELECT = `
  id, category_id AS categoryId, title, description,
  image_url AS imageUrl, in_stock AS inStock,
  COALESCE(show_in_order_filters, 1) AS showInOrderFilters,
  display_order AS displayOrder,
  IFNULL(japa_unlock_count, 0) AS japaUnlockCount,
  IFNULL(shipped_notify_title, '') AS shippedNotifyTitle,
  IFNULL(shipped_notify_message, '') AS shippedNotifyMessage,
  IFNULL(shipped_notify_image_url, '') AS shippedNotifyImageUrl,
  IFNULL(shipped_notify_video_url, '') AS shippedNotifyVideoUrl,
  translations, created_at AS createdAt, updated_at AS updatedAt
`;

export const listSevaHubCategories = async (): Promise<SevaHubCategory[]> => {
  await ensureTables();
  const rows = await mysql.query<any[]>(
    `
    SELECT ${CATEGORY_SELECT}
    FROM seva_hub_categories
    ORDER BY display_order ASC, created_at DESC
    `,
  );
  return (rows || []).map(toCategory);
};

export const getSevaHubCategory = async (
  idOrKey: string,
): Promise<SevaHubCategory | null> => {
  await ensureTables();
  const value = str(idOrKey);
  if (!value) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT ${CATEGORY_SELECT}
    FROM seva_hub_categories
    WHERE id = ? OR category_key = ?
    LIMIT 1
    `,
    [value, value],
  );
  return rows?.[0] ? toCategory(rows[0]) : null;
};

export const createSevaHubCategory = async (input: {
  name?: unknown;
  description?: unknown;
  imageUrl?: unknown;
  inStock?: unknown;
  showInOrderFilters?: unknown;
  displayOrder?: unknown;
  translations?: unknown;
  key?: unknown;
}): Promise<SevaHubCategory> => {
  await ensureTables();
  const translations = cleanTranslations(input.translations);
  const name =
    str(input.name).slice(0, 255) || str(translations.en?.title).slice(0, 255);
  if (!name) {
    const error: any = new Error('Category name is required.');
    error.statusCode = 400;
    throw error;
  }
  if (!translations.en) {
    translations.en = {
      title: name,
      description: str(input.description).slice(0, 4000),
    };
  } else {
    translations.en = {
      title: translations.en.title || name,
      description:
        translations.en.description || str(input.description).slice(0, 4000),
    };
  }
  const description =
    str(input.description).slice(0, 4000) ||
    str(translations.en.description).slice(0, 4000);
  let key = str(input.key).slice(0, 64) || slugifyKey(name);
  if (!key.startsWith('Hub_')) {
    key = `Hub_${key.replace(/^Hub_/, '')}`;
  }
  const existing = await getSevaHubCategory(key);
  if (existing) {
    key = `${key}_${Math.random().toString(36).slice(2, 6)}`.slice(0, 64);
  }
  const now = new Date().toISOString();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const imageUrl = str(input.imageUrl).slice(0, 2000);
  const inStock = input.inStock === false || input.inStock === 0 ? 0 : 1;
  const showInOrderFilters =
    input.showInOrderFilters === false || input.showInOrderFilters === 0 ? 0 : 1;
  const displayOrder = Number.isFinite(Number(input.displayOrder))
    ? Math.max(0, Math.floor(Number(input.displayOrder)))
    : 100;

  await mysql.query(
    `
    INSERT INTO seva_hub_categories
      (id, category_key, name, description, image_url, in_stock, show_in_order_filters, display_order, translations, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      key,
      name,
      description,
      imageUrl,
      inStock,
      showInOrderFilters,
      displayOrder,
      JSON.stringify(translations),
      now,
      now,
    ],
  );

  const created = await getSevaHubCategory(id);
  if (!created) {
    const error: any = new Error('Could not create seva category.');
    error.statusCode = 500;
    throw error;
  }
  return created;
};

export const updateSevaHubCategory = async (
  id: string,
  input: {
    name?: unknown;
    description?: unknown;
    imageUrl?: unknown;
    inStock?: unknown;
    showInOrderFilters?: unknown;
    displayOrder?: unknown;
    translations?: unknown;
  },
): Promise<SevaHubCategory> => {
  await ensureTables();
  const existing = await getSevaHubCategory(id);
  if (!existing) {
    const error: any = new Error('Seva category not found.');
    error.statusCode = 404;
    throw error;
  }
  const translations =
    input.translations !== undefined
      ? cleanTranslations(input.translations)
      : existing.translations;
  const name =
    input.name !== undefined
      ? str(input.name).slice(0, 255)
      : str(translations.en?.title) || existing.name;
  if (!name) {
    const error: any = new Error('Category name is required.');
    error.statusCode = 400;
    throw error;
  }
  const description =
    input.description !== undefined
      ? str(input.description).slice(0, 4000)
      : str(translations.en?.description) || existing.description;
  if (!translations.en) {
    translations.en = {title: name, description};
  } else {
    translations.en = {
      title: translations.en.title || name,
      description: translations.en.description || description,
    };
  }
  const imageUrl =
    input.imageUrl !== undefined
      ? str(input.imageUrl).slice(0, 2000)
      : existing.imageUrl;
  const inStock =
    input.inStock !== undefined
      ? input.inStock === false || input.inStock === 0
        ? 0
        : 1
      : existing.inStock
        ? 1
        : 0;
  const showInOrderFilters =
    input.showInOrderFilters !== undefined
      ? input.showInOrderFilters === false || input.showInOrderFilters === 0
        ? 0
        : 1
      : existing.showInOrderFilters
        ? 1
        : 0;
  const displayOrder =
    input.displayOrder !== undefined &&
    Number.isFinite(Number(input.displayOrder))
      ? Math.max(0, Math.floor(Number(input.displayOrder)))
      : existing.displayOrder;
  const now = new Date().toISOString();

  await mysql.query(
    `
    UPDATE seva_hub_categories
    SET name = ?, description = ?, image_url = ?, in_stock = ?, show_in_order_filters = ?, display_order = ?,
        translations = ?, updated_at = ?
    WHERE id = ?
    `,
    [
      name,
      description,
      imageUrl,
      inStock,
      showInOrderFilters,
      displayOrder,
      JSON.stringify(translations),
      now,
      existing.id,
    ],
  );

  const updated = await getSevaHubCategory(existing.id);
  if (!updated) {
    const error: any = new Error('Could not update seva category.');
    error.statusCode = 500;
    throw error;
  }
  return updated;
};

export const deleteSevaHubCategory = async (id: string): Promise<void> => {
  await ensureTables();
  const existing = await getSevaHubCategory(id);
  if (!existing) {
    const error: any = new Error('Seva category not found.');
    error.statusCode = 404;
    throw error;
  }
  await mysql.query(`DELETE FROM seva_hub_products WHERE category_id = ?`, [
    existing.id,
  ]);
  await mysql.query(`DELETE FROM seva_hub_categories WHERE id = ?`, [
    existing.id,
  ]);
};

export const listSevaHubProducts = async (
  categoryId: string,
): Promise<SevaHubProduct[]> => {
  await ensureTables();
  const category = await getSevaHubCategory(categoryId);
  if (!category) {
    return [];
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT ${PRODUCT_SELECT}
    FROM seva_hub_products
    WHERE category_id = ?
    ORDER BY display_order ASC, created_at DESC
    `,
    [category.id],
  );
  return (rows || []).map(toProduct);
};

export const getSevaHubProduct = async (
  id: string,
): Promise<SevaHubProduct | null> => {
  await ensureTables();
  const rows = await mysql.query<any[]>(
    `SELECT ${PRODUCT_SELECT} FROM seva_hub_products WHERE id = ? LIMIT 1`,
    [str(id)],
  );
  return rows?.[0] ? toProduct(rows[0]) : null;
};

export const createSevaHubProduct = async (
  categoryId: string,
  input: {
    title?: unknown;
    description?: unknown;
    imageUrl?: unknown;
    inStock?: unknown;
    showInOrderFilters?: unknown;
    displayOrder?: unknown;
    japaUnlockCount?: unknown;
    shippedNotifyTitle?: unknown;
    shippedNotifyMessage?: unknown;
    shippedNotifyImageUrl?: unknown;
    shippedNotifyVideoUrl?: unknown;
    translations?: unknown;
  },
): Promise<SevaHubProduct> => {
  await ensureTables();
  const category = await getSevaHubCategory(categoryId);
  if (!category) {
    const error: any = new Error('Seva category not found.');
    error.statusCode = 404;
    throw error;
  }
  const translations = cleanTranslations(input.translations);
  const title =
    str(input.title).slice(0, 255) ||
    str(translations.en?.title).slice(0, 255);
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }
  const description =
    str(input.description).slice(0, 4000) ||
    str(translations.en?.description).slice(0, 4000);
  if (!translations.en) {
    translations.en = {title, description};
  } else {
    translations.en = {
      title: translations.en.title || title,
      description: translations.en.description || description,
    };
  }
  const now = new Date().toISOString();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const imageUrl = str(input.imageUrl).slice(0, 2000);
  const inStock = input.inStock === false || input.inStock === 0 ? 0 : 1;
  const showInOrderFilters =
    input.showInOrderFilters === false || input.showInOrderFilters === 0 ? 0 : 1;
  const displayOrder = Number.isFinite(Number(input.displayOrder))
    ? Math.max(0, Math.floor(Number(input.displayOrder)))
    : 100;
  const japaUnlockCount = parseUnlockCount(
    input.japaUnlockCount ?? (input as any).japa_unlock_count,
  );
  const shippedNotifyTitle = str(input.shippedNotifyTitle).slice(0, 255);
  const shippedNotifyMessage = str(input.shippedNotifyMessage).slice(0, 4000);
  const shippedNotifyImageUrl = str(input.shippedNotifyImageUrl).slice(0, 2000);
  const shippedNotifyVideoUrl = str(input.shippedNotifyVideoUrl).slice(0, 2000);

  await mysql.query(
    `
    INSERT INTO seva_hub_products
      (id, category_id, title, description, image_url, in_stock, show_in_order_filters, display_order, japa_unlock_count,
       shipped_notify_title, shipped_notify_message, shipped_notify_image_url, shipped_notify_video_url,
       translations, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      category.id,
      title,
      description,
      imageUrl,
      inStock,
      showInOrderFilters,
      displayOrder,
      japaUnlockCount,
      shippedNotifyTitle,
      shippedNotifyMessage,
      shippedNotifyImageUrl,
      shippedNotifyVideoUrl,
      JSON.stringify(translations),
      now,
      now,
    ],
  );

  const created = await getSevaHubProduct(id);
  if (!created) {
    const error: any = new Error('Could not create subcategory item.');
    error.statusCode = 500;
    throw error;
  }
  return created;
};

export const updateSevaHubProduct = async (
  id: string,
  input: {
    title?: unknown;
    description?: unknown;
    imageUrl?: unknown;
    inStock?: unknown;
    showInOrderFilters?: unknown;
    displayOrder?: unknown;
    japaUnlockCount?: unknown;
    shippedNotifyTitle?: unknown;
    shippedNotifyMessage?: unknown;
    shippedNotifyImageUrl?: unknown;
    shippedNotifyVideoUrl?: unknown;
    translations?: unknown;
  },
): Promise<SevaHubProduct> => {
  await ensureTables();
  const existing = await getSevaHubProduct(id);
  if (!existing) {
    const error: any = new Error('Subcategory item not found.');
    error.statusCode = 404;
    throw error;
  }
  const translations =
    input.translations !== undefined
      ? cleanTranslations(input.translations)
      : existing.translations;
  const title =
    input.title !== undefined
      ? str(input.title).slice(0, 255)
      : str(translations.en?.title) || existing.title;
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }
  const description =
    input.description !== undefined
      ? str(input.description).slice(0, 4000)
      : str(translations.en?.description) || existing.description;
  if (!translations.en) {
    translations.en = {title, description};
  } else {
    translations.en = {
      title: translations.en.title || title,
      description: translations.en.description || description,
    };
  }
  const imageUrl =
    input.imageUrl !== undefined
      ? str(input.imageUrl).slice(0, 2000)
      : existing.imageUrl;
  const inStock =
    input.inStock !== undefined
      ? input.inStock === false || input.inStock === 0
        ? 0
        : 1
      : existing.inStock
        ? 1
        : 0;
  const showInOrderFilters =
    input.showInOrderFilters !== undefined
      ? input.showInOrderFilters === false || input.showInOrderFilters === 0
        ? 0
        : 1
      : existing.showInOrderFilters
        ? 1
        : 0;
  const displayOrder =
    input.displayOrder !== undefined &&
    Number.isFinite(Number(input.displayOrder))
      ? Math.max(0, Math.floor(Number(input.displayOrder)))
      : existing.displayOrder;
  const japaUnlockCount =
    input.japaUnlockCount !== undefined ||
    (input as any).japa_unlock_count !== undefined
      ? parseUnlockCount(
          input.japaUnlockCount ?? (input as any).japa_unlock_count,
        )
      : existing.japaUnlockCount;
  const shippedNotifyTitle =
    input.shippedNotifyTitle !== undefined
      ? str(input.shippedNotifyTitle).slice(0, 255)
      : existing.shippedNotifyTitle;
  const shippedNotifyMessage =
    input.shippedNotifyMessage !== undefined
      ? str(input.shippedNotifyMessage).slice(0, 4000)
      : existing.shippedNotifyMessage;
  const shippedNotifyImageUrl =
    input.shippedNotifyImageUrl !== undefined
      ? str(input.shippedNotifyImageUrl).slice(0, 2000)
      : existing.shippedNotifyImageUrl;
  const shippedNotifyVideoUrl =
    input.shippedNotifyVideoUrl !== undefined
      ? str(input.shippedNotifyVideoUrl).slice(0, 2000)
      : existing.shippedNotifyVideoUrl;
  const now = new Date().toISOString();

  await mysql.query(
    `
    UPDATE seva_hub_products
    SET title = ?, description = ?, image_url = ?, in_stock = ?,
        show_in_order_filters = ?,
        display_order = ?, japa_unlock_count = ?,
        shipped_notify_title = ?, shipped_notify_message = ?,
        shipped_notify_image_url = ?, shipped_notify_video_url = ?,
        translations = ?, updated_at = ?
    WHERE id = ?
    `,
    [
      title,
      description,
      imageUrl,
      inStock,
      showInOrderFilters,
      displayOrder,
      japaUnlockCount,
      shippedNotifyTitle,
      shippedNotifyMessage,
      shippedNotifyImageUrl,
      shippedNotifyVideoUrl,
      JSON.stringify(translations),
      now,
      existing.id,
    ],
  );

  const updated = await getSevaHubProduct(existing.id);
  if (!updated) {
    const error: any = new Error('Could not update subcategory item.');
    error.statusCode = 500;
    throw error;
  }
  return updated;
};

export const deleteSevaHubProduct = async (id: string): Promise<void> => {
  await ensureTables();
  await mysql.query(`DELETE FROM seva_hub_products WHERE id = ?`, [str(id)]);
};

export const findSevaHubProductByTitle = async (
  productTitle: string,
): Promise<SevaHubProduct | null> => {
  const needle = str(productTitle).toLowerCase();
  if (!needle) {
    return null;
  }
  await ensureTables();
  const rows = await mysql.query<any[]>(
    `
    SELECT ${PRODUCT_SELECT}
    FROM seva_hub_products
    WHERE lower(trim(title)) = ?
    LIMIT 1
    `,
    [needle],
  );
  return rows?.[0] ? toProduct(rows[0]) : null;
};

export type DynamicOrderFilterItem = {
  id: string;
  label: string;
  categoryKey: string;
  productTitle?: string;
};

/**
 * Returns dynamic order-filter items for Admin dropdowns (Orders, Order History, Cancelled).
 * - If a Seva Hub category has showInOrderFilters = true:
 *   - If it has products with showInOrderFilters = true, emit each product (e.g. the 2 Lekhana books)
 *     so Admin can filter each item separately; if it has no products, emit the category itself.
 */
export const listOrderFilterItems = async (): Promise<DynamicOrderFilterItem[]> => {
  await ensureTables();
  const categories = await listSevaHubCategories();
  const items: DynamicOrderFilterItem[] = [];
  for (const cat of categories) {
    if (!cat.showInOrderFilters) {
      continue;
    }
    const products = await listSevaHubProducts(cat.id);
    if (products.length > 0) {
      for (const prod of products) {
        if (!prod.showInOrderFilters) {
          continue;
        }
        items.push({
          id: `HUB_PROD:${cat.key}:${prod.title}`,
          label: prod.title,
          categoryKey: cat.key,
          productTitle: prod.title,
        });
      }
    } else {
      items.push({
        id: `HUB_CAT:${cat.key}`,
        label: cat.name,
        categoryKey: cat.key,
      });
    }
  }
  return items;
};
