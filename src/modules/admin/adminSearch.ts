/**
 * Search helpers for admin order lists. Match-only: they never change data.
 */

/** Lowercase letters and digits only: "BL-0300", "bl0300", "#BL 0300" all become "bl0300". */
export const compactText = (value?: string): string =>
  String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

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

/**
 * Format-tolerant match for admin list searches. Matches when the typed text is
 * found as typed, with spaces/dashes/symbols ignored, or (for phone fields) as a
 * phone number in any format: "+91 81259 44079", "91-8125944079", "8125944079".
 */
export const matchesAdminSearch = (
  query: string,
  textFields: Array<string | number | null | undefined>,
  phoneFields: Array<string | number | null | undefined> = [],
): boolean => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return true;
  }
  const texts = textFields.map(field => String(field ?? ''));
  if (texts.some(text => text.toLowerCase().includes(q))) {
    return true;
  }
  const compactQuery = compactText(q);
  if (
    compactQuery.length >= 2 &&
    texts.some(text => compactText(text).includes(compactQuery))
  ) {
    return true;
  }
  const candidates = phoneSearchCandidates(q);
  if (candidates.length === 0) {
    return false;
  }
  return [...phoneFields, ...textFields].some(field => {
    const digits = String(field ?? '').replace(/\D/g, '');
    return digits.length >= 4 && candidates.some(c => digits.includes(c));
  });
};
