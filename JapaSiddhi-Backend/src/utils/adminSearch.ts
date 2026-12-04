/**
 * Search helpers for admin screens. Read-only: they only widen what a search
 * matches (order numbers and phone numbers). They never change stored data.
 */

/** Characters ignored when comparing order numbers and phone numbers. */
const IGNORED_SEPARATORS = ['-', ' ', '#', '_', '.', '/', '+', '(', ')'];

/** Lowercase letters and digits only: "BL-0300", "bl0300", "#BL 0300" all become "bl0300". */
export const compactSearch = (value: string): string =>
  String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * SQL expression for a stored column with the same separators removed, so it
 * can be compared with compactSearch(). Plain LOWER/REPLACE keeps it portable.
 */
export const sqlCompact = (column: string): string => {
  let expr = `LOWER(IFNULL(${column}, ''))`;
  for (const sep of IGNORED_SEPARATORS) {
    expr = `REPLACE(${expr}, '${sep}', '')`;
  }
  return expr;
};

/**
 * Phone digits to try for a typed number. For "+91 81259 44079" this gives the
 * full "918125944079" and the national "8125944079". A leading 0 is also tried
 * without the 0. Anything shorter than 4 digits is ignored.
 */
export const phoneSearchCandidates = (value: string): string[] => {
  const digits = String(value || '').replace(/\D/g, '');
  const out = new Set<string>();
  if (digits.length >= 4) {
    out.add(digits);
  }
  if (digits.length > 4 && digits.startsWith('91')) {
    out.add(digits.slice(2));
  }
  if (digits.length > 4 && digits.startsWith('0')) {
    out.add(digits.slice(1));
  }
  return [...out].filter(candidate => candidate.length >= 4);
};

/** Extra OR clause for order numbers. Needs at least 3 letters/digits typed. */
export const orderNumberSearchClause = (
  q: string,
  column = 'o.order_number',
): {sql: string; params: string[]} => {
  const key = compactSearch(q);
  if (key.length < 3) {
    return {sql: '', params: []};
  }
  return {
    sql: `OR ${sqlCompact(column)} LIKE ?`,
    params: [`%${key}%`],
  };
};

/** Extra OR clauses for phone numbers, one per candidate digit string. */
export const phoneSearchClause = (
  q: string,
  column: string,
): {sql: string; params: string[]} => {
  const candidates = phoneSearchCandidates(q);
  return {
    sql: candidates.map(() => `OR ${sqlCompact(column)} LIKE ?`).join('\n'),
    params: candidates.map(candidate => `%${candidate}%`),
  };
};
