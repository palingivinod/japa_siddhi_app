/**
 * Homam Updates / Anna Seva updates on the member app:
 * - Show every post from the latest admin update day (IST calendar day).
 * - When admin posts on a new day, older days are hidden.
 * - After 48 hours from the latest post's time, hide everything until admin
 *   posts again.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

/** India calendar day key for an ISO / SQL timestamp. */
export const istDayKey = (raw: string): string => {
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms)) {
    return '';
  }
  const ist = new Date(ms + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * Keep only the latest update day's posts. Empty if the newest post is older
 * than 48 hours. Expects newest-first order.
 */
export const filterVisibleSevaUpdates = <T extends {createdAt: string}>(
  rows: T[],
): T[] => {
  if (!rows.length) {
    return [];
  }
  const latestMs = new Date(rows[0].createdAt).getTime();
  if (!Number.isFinite(latestMs)) {
    return [];
  }
  // 48 hours from the admin's latest update time.
  if (Date.now() - latestMs > FORTY_EIGHT_HOURS_MS) {
    return [];
  }
  const day = istDayKey(rows[0].createdAt);
  if (!day) {
    return [];
  }
  return rows.filter(row => istDayKey(row.createdAt) === day);
};
