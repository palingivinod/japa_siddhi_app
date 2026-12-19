/** Product-order statuses that no longer block new orders. */
export const isClosedOrderStatus = (raw?: string | null) => {
  const status = String(raw || '')
    .toUpperCase()
    .replace(/[-\s]/g, '_');
  return (
    status === 'DELIVERED' ||
    status === 'CANCELLED' ||
    status === 'CANCELED'
  );
};

/** Homam / Annadanam / Temple Prathista Yantra are excluded from product-order locks. */
export const isProductOrderRow = (ord: any) => {
  const type = String(ord?.orderType || ord?.order_type || '').toUpperCase();
  const num = String(ord?.orderNumber || ord?.order_number || '')
    .replace(/^#/, '')
    .toUpperCase();
  return (
    type !== 'NITHYA_HOMAM' &&
    type !== 'ANNADANAM' &&
    type !== 'TEMPLE_PRATHISTA_YANTRA' &&
    !num.startsWith('TPY')
  );
};

export const isSoftDeletedOrder = (ord: any) =>
  Boolean(Number(ord?.deletedByUser ?? ord?.deleted_by_user ?? 0));

/** Normalize GET /orders payload shapes. */
export const ordersFromApiResponse = (ordersRes: any): any[] => {
  const raw = ordersRes?.data?.data ?? ordersRes?.data ?? ordersRes;
  return Array.isArray(raw) ? raw : [];
};

/**
 * Any undelivered product order — blocks placing another product order
 * until the open one is Delivered (or cancelled). Soft-deleted rows are ignored
 * here (delete is only allowed after deliver/cancel).
 */
export const findOpenProductOrder = (orders: any[] | null | undefined) => {
  const list = Array.isArray(orders) ? orders : [];
  return (
    list.find(ord => {
      if (isSoftDeletedOrder(ord)) {
        return false;
      }
      if (!isProductOrderRow(ord)) {
        return false;
      }
      const status = ord?.orderStatus || ord?.order_status || ord?.status;
      return !isClosedOrderStatus(status);
    }) || null
  );
};

const productLabelFromOrderType = (rawType?: string | null) => {
  const type = String(rawType || '')
    .toUpperCase()
    .replace(/[-\s]/g, '_');
  if (type === 'HOMA_BHASMA') {
    return 'Homa Bhasmam';
  }
  if (type === 'GOU_MAYA_BHASMA') {
    return 'Gou Maya Bhasmam';
  }
  if (type === 'BIRAVA_PENDANT') {
    return 'Bhirava Pendent';
  }
  if (type === 'SHIVAKOTI_BOOKS') {
    return 'Shivakoti Books';
  }
  if (type === 'RAMAKOTI_BOOKS') {
    return 'Ramakoti Books';
  }
  if (type === 'BAANALINGAM' || type === 'BANA_LINGAM') {
    return 'Baanalingam';
  }
  if (type === 'YANTRAS') {
    return 'Yantras';
  }
  if (type === 'SEVA_HUB' || type.startsWith('HUB_')) {
    return 'Seva Hub item';
  }
  return '';
};

/** Infer product label from order-number prefix (HB313 → Homa Bhasmam). */
export const productLabelFromOrderNumber = (rawNumber?: string | null) => {
  const num = String(rawNumber || '')
    .trim()
    .toUpperCase()
    .replace(/^#/, '');
  if (num.startsWith('HB')) {
    return 'Homa Bhasmam';
  }
  if (num.startsWith('PB') || num.startsWith('GM')) {
    return 'Gou Maya Bhasmam';
  }
  if (num.startsWith('BP')) {
    return 'Bhirava Pendent';
  }
  if (num.startsWith('SK')) {
    return 'Shivakoti Books';
  }
  if (num.startsWith('RK')) {
    return 'Ramakoti Books';
  }
  if (num.startsWith('BL') || num.startsWith('MS') || num.startsWith('MSC')) {
    return 'Baanalingam';
  }
  if (num.startsWith('YT')) {
    return 'Yantras';
  }
  if (num.startsWith('SV')) {
    return 'Seva Hub item';
  }
  return '';
};

/** Human-readable product + order number for the open-order block UI. */
export const describeOpenProductOrder = (
  ord: any,
): {product: string; orderNumber: string} => {
  const orderNumber = String(
    ord?.orderNumber || ord?.order_number || '',
  ).trim();
  const fromFields = String(
    ord?.itemName ||
      ord?.item_name ||
      ord?.productName ||
      ord?.product_name ||
      '',
  ).trim();
  const fromType = productLabelFromOrderType(
    ord?.orderType || ord?.order_type,
  );
  const fromNumber = productLabelFromOrderNumber(orderNumber);
  const product =
    fromFields ||
    fromType ||
    fromNumber ||
    (orderNumber ? `Order ${orderNumber}` : 'an order');
  return {product, orderNumber};
};

/** Fallback English copy when i18n key is missing. */
export const openOrderBlockFallbackMessage = (ord: any) => {
  const {product, orderNumber} = describeOpenProductOrder(ord);
  if (!orderNumber) {
    return 'Already one order is in review. You can order another once your previous order is delivered.';
  }
  return `You already have ${product} (${orderNumber}) in progress. You can request again after it is delivered.`;
};
