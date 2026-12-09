import {Alert} from 'react-native';

import apiService from '../services/apiService';

export type AdminOrderBlockInfo = {
  blocked: boolean;
  orderName: string;
  orderId: string;
};

type TranslateFn = (
  key: string,
  vars?: Record<string, string | number>,
) => string;

/** Fallback English when i18n key is missing. */
export const adminOrderBlockFallbackMessage = (
  orderName?: string,
  orderId?: string,
) => {
  const name = String(orderName || 'your order').trim() || 'your order';
  const id = String(orderId || '—').trim() || '—';
  return `You haven't received the order ${name} (${id}) from delivery. It returned to Trust, so you won't be able to order again. For further access, connect with admin.`;
};

export const fetchAdminOrderBlock =
  async (): Promise<AdminOrderBlockInfo | null> => {
    try {
      const response = await apiService.get('/orders/order-block-status');
      const data = response.data?.data;
      if (!data || !data.blocked) {
        return null;
      }
      return {
        blocked: true,
        orderName: String(data.orderName || '').trim() || 'your order',
        orderId: String(data.orderId || '').trim() || '—',
      };
    } catch {
      return null;
    }
  };

/** Popup with OK only — used whenever a blocked user tries to order. */
export const showAdminOrderBlockAlert = (
  t: TranslateFn,
  block: Pick<AdminOrderBlockInfo, 'orderName' | 'orderId'>,
) => {
  const title =
    t('adminOrderBlockTitle') || 'Unable to place order';
  const message =
    t('adminOrderBlockMessage', {
      orderName: block.orderName || 'your order',
      orderId: block.orderId || '—',
    }) || adminOrderBlockFallbackMessage(block.orderName, block.orderId);
  Alert.alert(title, message, [{text: t('ok') || 'OK'}]);
};

/**
 * Returns true when the user is admin-blocked (and shows the popup).
 * Call before starting / submitting any product order.
 */
export const guardAdminOrderBlock = async (
  t: TranslateFn,
): Promise<boolean> => {
  const block = await fetchAdminOrderBlock();
  if (!block?.blocked) {
    return false;
  }
  showAdminOrderBlockAlert(t, block);
  return true;
};
