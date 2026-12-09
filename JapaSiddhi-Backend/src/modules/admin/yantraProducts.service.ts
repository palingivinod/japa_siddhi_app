import mysql from '../../database/mysql';

/**
 * Yantras Seva Hub subcategories: admin-managed items with image, title,
 * description, and In/Out of stock. Members pick one, then use the normal
 * SevaRequest delivery form (not BanaLingam).
 *
 * Title/description support the same 5-language pack as notifications/banners:
 * { en|te|hi|ta|kn: { title, description } }.
 */
export type YantraLangFields = {
  title?: string;
  description?: string;
};

export type YantraProduct = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  displayOrder: number;
  /** Absolute completed japas required to order. 0 = unlocked for everyone. */
  japaUnlockCount: number;
  translations: Record<string, YantraLangFields>;
  createdAt: string;
  updatedAt: string;
};

let tableReady = false;

const str = (value: unknown) => String(value ?? '').trim();

const parseTranslations = (raw: unknown): Record<string, YantraLangFields> => {
  if (!raw) {
    return {};
  }
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, YantraLangFields>;
  }
  try {
    const parsed = JSON.parse(String(raw));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, YantraLangFields>)
      : {};
  } catch {
    return {};
  }
};

const cleanTranslations = (
  raw: unknown,
): Record<string, YantraLangFields> => {
  const source = parseTranslations(raw);
  const out: Record<string, YantraLangFields> = {};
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

const parseUnlockCount = (raw: unknown): number => {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(n, 100000000);
};

const ensureTable = async () => {
  if (tableReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS yantra_products (
        id VARCHAR(40) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        image_url TEXT NULL,
        in_stock TINYINT(1) NOT NULL DEFAULT 1,
        display_order INT NOT NULL DEFAULT 100,
        japa_unlock_count INT NOT NULL DEFAULT 0,
        translations TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS yantra_products (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        image_url TEXT,
        in_stock INTEGER NOT NULL DEFAULT 1,
        display_order INTEGER NOT NULL DEFAULT 100,
        japa_unlock_count INTEGER NOT NULL DEFAULT 0,
        translations TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE yantra_products ADD COLUMN translations TEXT NULL`
        : `ALTER TABLE yantra_products ADD COLUMN translations TEXT`,
    );
  } catch {
    // column already exists
  }
  try {
    await mysql.query(
      engine === 'mysql'
        ? `ALTER TABLE yantra_products ADD COLUMN japa_unlock_count INT NOT NULL DEFAULT 0`
        : `ALTER TABLE yantra_products ADD COLUMN japa_unlock_count INTEGER NOT NULL DEFAULT 0`,
    );
  } catch {
    // column already exists
  }
  // Defaults for the two known Yantra items (titles stay as admin entered them).
  // Runs when the column is first added, and once more for DBs that already had
  // the column at 0 after an earlier deploy.
  const seedKnownUnlocks = async () => {
    await mysql.query(
      `
      UPDATE yantra_products
      SET japa_unlock_count = 100000
      WHERE IFNULL(japa_unlock_count, 0) = 0
        AND (
          lower(title) LIKE '%mrityunjaya%'
          OR lower(title) LIKE '%mrutunjaya%'
          OR lower(title) LIKE '%murtunjaya%'
          OR title LIKE '%मृत्युंजय%'
        )
      `,
    );
    await mysql.query(
      `
      UPDATE yantra_products
      SET japa_unlock_count = 200000
      WHERE IFNULL(japa_unlock_count, 0) = 0
        AND (
          lower(title) LIKE '%sri chakra%'
          OR lower(title) LIKE '%sree chakra%'
          OR lower(title) LIKE '%sri chakram%'
          OR lower(title) LIKE '%sree chakram%'
        )
      `,
    );
  };
  try {
    await seedKnownUnlocks();
  } catch {
    // best-effort seed
  }
  tableReady = true;
};

const toProduct = (row: any): YantraProduct => {
  const translations = parseTranslations(row.translations);
  const title = str(row.title);
  const description = str(row.description);
  // Seed English pack from primary columns when older rows have no translations.
  if (!translations.en && (title || description)) {
    translations.en = {title, description};
  }
  return {
    id: String(row.id),
    title,
    description,
    imageUrl: str(row.imageUrl),
    inStock: Number(row.inStock) !== 0 && row.inStock !== false,
    displayOrder: Number(row.displayOrder) || 100,
    japaUnlockCount: parseUnlockCount(row.japaUnlockCount),
    translations,
    createdAt: str(row.createdAt),
    updatedAt: str(row.updatedAt),
  };
};

const SELECT = `
  id, title, description, image_url AS imageUrl,
  in_stock AS inStock, display_order AS displayOrder,
  IFNULL(japa_unlock_count, 0) AS japaUnlockCount,
  translations, created_at AS createdAt, updated_at AS updatedAt
`;

/** Admin: every yantra item, including out of stock. */
export const listYantraProducts = async (): Promise<YantraProduct[]> => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `
    SELECT ${SELECT}
    FROM yantra_products
    ORDER BY display_order ASC, created_at DESC
    `,
  );
  return (rows || []).map(toProduct);
};

/** Members: all items (OOS still listed so devotees can see what’s coming). */
export const listYantraProductsForMembers = async (): Promise<
  YantraProduct[]
> => {
  return listYantraProducts();
};

export const getYantraProduct = async (
  id: string,
): Promise<YantraProduct | null> => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `SELECT ${SELECT} FROM yantra_products WHERE id = ? LIMIT 1`,
    [str(id)],
  );
  const row = rows?.[0];
  return row ? toProduct(row) : null;
};

export const createYantraProduct = async (input: {
  title?: unknown;
  description?: unknown;
  imageUrl?: unknown;
  inStock?: unknown;
  displayOrder?: unknown;
  japaUnlockCount?: unknown;
  translations?: unknown;
}): Promise<YantraProduct> => {
  await ensureTable();
  const translations = cleanTranslations(input.translations);
  const title =
    str(input.title).slice(0, 255) ||
    str(translations.en?.title).slice(0, 255);
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }
  const now = new Date().toISOString();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
  const imageUrl = str(input.imageUrl).slice(0, 2000);
  const inStock = input.inStock === false || input.inStock === 0 ? 0 : 1;
  const displayOrder = Number.isFinite(Number(input.displayOrder))
    ? Math.max(0, Math.floor(Number(input.displayOrder)))
    : 100;
  const japaUnlockCount = parseUnlockCount(
    input.japaUnlockCount ?? (input as any).japa_unlock_count,
  );

  await mysql.query(
    `
    INSERT INTO yantra_products
      (id, title, description, image_url, in_stock, display_order, japa_unlock_count, translations, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      title,
      description,
      imageUrl,
      inStock,
      displayOrder,
      japaUnlockCount,
      JSON.stringify(translations),
      now,
      now,
    ],
  );

  const created = await getYantraProduct(id);
  if (!created) {
    const error: any = new Error('Could not create yantra item.');
    error.statusCode = 500;
    throw error;
  }
  return created;
};

export const updateYantraProduct = async (
  id: string,
  input: {
    title?: unknown;
    description?: unknown;
    imageUrl?: unknown;
    inStock?: unknown;
    displayOrder?: unknown;
    japaUnlockCount?: unknown;
    translations?: unknown;
  },
): Promise<YantraProduct> => {
  await ensureTable();
  const existing = await getYantraProduct(id);
  if (!existing) {
    const error: any = new Error('Yantra item not found.');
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
  const now = new Date().toISOString();

  await mysql.query(
    `
    UPDATE yantra_products
    SET title = ?, description = ?, image_url = ?, in_stock = ?,
        display_order = ?, japa_unlock_count = ?, translations = ?, updated_at = ?
    WHERE id = ?
    `,
    [
      title,
      description,
      imageUrl,
      inStock,
      displayOrder,
      japaUnlockCount,
      JSON.stringify(translations),
      now,
      str(id),
    ],
  );

  const updated = await getYantraProduct(id);
  if (!updated) {
    const error: any = new Error('Could not update yantra item.');
    error.statusCode = 500;
    throw error;
  }
  return updated;
};

export const deleteYantraProduct = async (id: string): Promise<void> => {
  await ensureTable();
  await mysql.query(`DELETE FROM yantra_products WHERE id = ?`, [str(id)]);
};
