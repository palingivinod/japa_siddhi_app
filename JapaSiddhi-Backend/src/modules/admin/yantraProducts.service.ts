import mysql from '../../database/mysql';

/**
 * Yantras Seva Hub subcategories: admin-managed items with image, title,
 * description, and In/Out of stock. Members pick one, then use the normal
 * SevaRequest delivery form (not BanaLingam).
 */
export type YantraProduct = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
};

let tableReady = false;

const str = (value: unknown) => String(value ?? '').trim();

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
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
  tableReady = true;
};

const toProduct = (row: any): YantraProduct => ({
  id: String(row.id),
  title: str(row.title),
  description: str(row.description),
  imageUrl: str(row.imageUrl),
  inStock: Number(row.inStock) !== 0 && row.inStock !== false,
  displayOrder: Number(row.displayOrder) || 100,
  createdAt: str(row.createdAt),
  updatedAt: str(row.updatedAt),
});

const SELECT = `
  id, title, description, image_url AS imageUrl,
  in_stock AS inStock, display_order AS displayOrder,
  created_at AS createdAt, updated_at AS updatedAt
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
}): Promise<YantraProduct> => {
  await ensureTable();
  const title = str(input.title).slice(0, 255);
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }
  const now = new Date().toISOString();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const description = str(input.description).slice(0, 4000);
  const imageUrl = str(input.imageUrl).slice(0, 2000);
  const inStock = input.inStock === false || input.inStock === 0 ? 0 : 1;
  const displayOrder = Number.isFinite(Number(input.displayOrder))
    ? Math.max(0, Math.floor(Number(input.displayOrder)))
    : 100;

  await mysql.query(
    `
    INSERT INTO yantra_products
      (id, title, description, image_url, in_stock, display_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [id, title, description, imageUrl, inStock, displayOrder, now, now],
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
  },
): Promise<YantraProduct> => {
  await ensureTable();
  const existing = await getYantraProduct(id);
  if (!existing) {
    const error: any = new Error('Yantra item not found.');
    error.statusCode = 404;
    throw error;
  }

  const title =
    input.title !== undefined
      ? str(input.title).slice(0, 255)
      : existing.title;
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }
  const description =
    input.description !== undefined
      ? str(input.description).slice(0, 4000)
      : existing.description;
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
  const now = new Date().toISOString();

  await mysql.query(
    `
    UPDATE yantra_products
    SET title = ?, description = ?, image_url = ?, in_stock = ?,
        display_order = ?, updated_at = ?
    WHERE id = ?
    `,
    [title, description, imageUrl, inStock, displayOrder, now, str(id)],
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
