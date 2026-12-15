/**
 * Resolve a payment UTR / transaction id from common donation/order fields.
 * Prefers explicit utr / transactionId, then remarks labels.
 */
export const resolvePaymentUtr = (row: {
  utr?: string | null;
  transactionId?: string | null;
  paymentId?: string | null;
  remarks?: string | null;
}): string => {
  const direct = String(
    row.utr || row.transactionId || row.paymentId || '',
  ).trim();
  if (direct) {
    return direct;
  }
  const remarks = String(row.remarks || '');
  const utrMatch = remarks.match(/UTR:\s*([A-Z0-9]+)/i);
  if (utrMatch?.[1]) {
    return utrMatch[1].trim();
  }
  const txnMatch = remarks.match(
    /(?:Txn(?:\s*ID)?|Transaction(?:\s*ID)?):\s*([A-Z0-9]+)/i,
  );
  if (txnMatch?.[1]) {
    return txnMatch[1].trim();
  }
  return '';
};

/** Display helper — shows a dash when missing. */
export const formatPaymentUtr = (row: {
  utr?: string | null;
  transactionId?: string | null;
  paymentId?: string | null;
  remarks?: string | null;
}): string => resolvePaymentUtr(row) || '—';
