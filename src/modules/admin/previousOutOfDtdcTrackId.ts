export type PreviousOutOfDtdcTrackId = {
  orderId: string;
  trackId: string;
  platformId: number | null;
};

export const mapPreviousOutOfDtdcTrackIds = (
  rows: unknown,
): PreviousOutOfDtdcTrackId[] => {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows
    .map((row: any) => ({
      orderId: String(row?.orderId || row?.id || ''),
      trackId: String(row?.trackId || row?.outDtdcTrackId || '').trim(),
      platformId: Number(row?.platformId || row?.outDtdcPlatformId || 0) || null,
    }))
    .filter(row => row.orderId && row.trackId);
};

/** Show one previous ID. Prefer the same platform, and skip the current order. */
export const pickPreviousOutOfDtdcTrackId = (
  recent: PreviousOutOfDtdcTrackId[],
  orderId: string,
  platformId: string,
) => {
  const others = recent.filter(
    row => row.orderId !== String(orderId) && row.trackId,
  );
  if (platformId) {
    const samePlatform = others.find(
      row => String(row.platformId || '') === String(platformId),
    );
    if (samePlatform) {
      return samePlatform.trackId;
    }
  }
  return others[0]?.trackId || '';
};

/** Show the one previous ID only while the admin is typing a matching start. */
export const suggestPreviousOutOfDtdcTrackId = (
  previousTrackId: string,
  typed: string,
) => {
  const suggestion = String(previousTrackId || '').trim();
  const query = String(typed || '').trim();
  if (!suggestion || !query) {
    return '';
  }
  if (suggestion.toUpperCase() === query.toUpperCase()) {
    return '';
  }
  return suggestion.toUpperCase().startsWith(query.toUpperCase())
    ? suggestion
    : '';
};
