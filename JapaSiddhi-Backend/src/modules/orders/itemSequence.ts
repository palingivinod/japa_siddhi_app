/**
 * Per-item order sequence for admin (Item #1, #2, …).
 * Devotee-facing order numbers are unchanged; this is an admin count aid.
 */

/** Digits at the end of BL-0300 / PB72 / #RK05 → 300 / 72 / 5. */
export const sequenceFromOrderNumber = (orderNumber: unknown): number => {
  const raw = String(orderNumber || '')
    .trim()
    .replace(/^#/, '');
  if (!raw) {
    return 0;
  }
  const dashed = raw.match(/^[A-Za-z]{2,4}-(\d+)$/);
  if (dashed) {
    return Number(dashed[1]) || 0;
  }
  const glued = raw.match(/^[A-Za-z]{2,4}(\d+)$/);
  if (glued) {
    return Number(glued[1]) || 0;
  }
  const trailing = raw.match(/(\d+)\s*$/);
  return trailing ? Number(trailing[1]) || 0 : 0;
};

/** Group key so each product/type keeps its own 1, 2, 3… counter. */
export const itemSequenceKey = (input: {
  orderType?: unknown;
  itemName?: unknown;
  orderNumber?: unknown;
}): string => {
  const type = String(input.orderType || '')
    .trim()
    .toUpperCase();
  if (type && type !== 'OTHER' && type !== 'UNKNOWN') {
    return `type:${type}`;
  }
  const num = String(input.orderNumber || '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();
  const prefix = num.match(/^([A-Z]{2,4})(?:-|\d)/);
  if (prefix) {
    const code = prefix[1] === 'GM' ? 'PB' : prefix[1];
    return `prefix:${code}`;
  }
  const name = String(input.itemName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return name ? `name:${name}` : 'name:unknown';
};
