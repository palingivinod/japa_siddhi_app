/** Routes that support admin In/Out of Stock for seva offerings. */
export const SEVA_STOCK_ROUTES = [
  'BanaLingam',
  'RamakotiBooks',
  'HomaBhasma',
  'BiravaPendant',
  'ShivakotiBooks',
  'GouMayaBhasma',
  'Yantras',
] as const;

export type SevaStockRoute = (typeof SEVA_STOCK_ROUTES)[number];

/** Default Out of Stock until admin enables (matches backend). */
const DEFAULT_OUT_OF_STOCK = new Set<string>(['Yantras']);

export const isSevaStockRoute = (route: string): boolean =>
  (SEVA_STOCK_ROUTES as readonly string[]).includes(route) ||
  route.startsWith('Hub_') ||
  route === 'SevaHubCatalog';

/** Map app route → backend stock key. */
export const sevaStockKeyForRoute = (
  route: string,
  stockKey?: string,
): string | null => {
  if (stockKey) {
    return stockKey;
  }
  if (route.startsWith('Hub_')) {
    return route;
  }
  switch (route) {
    case 'BanaLingam':
      return 'BanaLingam';
    case 'RamakotiBooks':
      return 'RamakotiBooks';
    case 'HomaBhasma':
      return 'HomaBhasma';
    case 'BiravaPendant':
      return 'BiravaPendant';
    case 'ShivakotiBooks':
      return 'ShivakotiBooks';
    case 'GouMayaBhasma':
      return 'GouMayaBhasma';
    case 'Yantras':
      return 'Yantras';
    default:
      return null;
  }
};

export type SevaOfferingsStockMap = Record<string, {inStock?: boolean}>;

export const isSevaOfferingInStock = (
  stock: SevaOfferingsStockMap | null | undefined,
  route: string,
  stockKey?: string,
): boolean => {
  const key = sevaStockKeyForRoute(route, stockKey);
  if (!key) {
    return true;
  }
  const row = stock?.[key];
  if (!row) {
    return !DEFAULT_OUT_OF_STOCK.has(key);
  }
  return row.inStock !== false;
};
