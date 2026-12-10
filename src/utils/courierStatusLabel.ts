/**
 * Human-readable DTDC / courier status for My Orders screens.
 * Prefer mapped courierStatus codes; fall back to courierRawStatus text.
 */
export const formatCourierStatusLabel = (
  item: any,
  t: (key: any, vars?: Record<string, string | number>) => string,
): string => {
  const courier = String(
    item?.courierStatus || item?.courier_status || '',
  )
    .toUpperCase()
    .replace(/[-\s]+/g, '_');
  const order = String(item?.orderStatus || item?.status || '')
    .toUpperCase()
    .replace(/[-\s]+/g, '_');
  const raw = String(
    item?.courierRawStatus ||
      item?.courier_raw_status ||
      item?.currentStatus ||
      '',
  ).trim();

  if (
    (order === 'DELIVERED' || courier === 'DELIVERED') &&
    !courier.includes('OUT_FOR')
  ) {
    return t('orderTabDelivered') || 'Delivered';
  }
  if (courier === 'OUT_FOR_DELIVERY') {
    return t('courierStatusOutForDelivery') || 'Out for delivery';
  }
  if (courier === 'IN_TRANSIT') {
    return t('courierStatusInTransit') || 'In transit';
  }
  if (courier === 'PICKUP_SCHEDULED') {
    return t('courierStatusPickupScheduled') || 'Pickup scheduled';
  }
  if (courier === 'PICKED_UP') {
    return t('courierStatusPickedUp') || 'Picked up';
  }
  if (courier === 'DISPATCHED') {
    return t('courierStatusDispatched') || 'Dispatched';
  }
  if (courier === 'BOOKED') {
    return t('courierStatusBooked') || 'Booked with courier';
  }
  if (
    order === 'CANCELLED' ||
    order === 'CANCELED' ||
    courier === 'CANCELLED' ||
    courier === 'CANCELED'
  ) {
    return t('orderTabCancelled') || 'Cancelled';
  }
  if (courier === 'RTO') {
    return t('courierStatusRto') || 'Return to origin';
  }
  if (order === 'SHIPPED' || courier === 'SHIPPED') {
    if (raw) {
      return raw;
    }
    return t('orderTabShipped') || 'Shipped';
  }
  if (raw) {
    return raw;
  }
  return '';
};
