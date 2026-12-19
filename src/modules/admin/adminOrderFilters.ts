import apiService from '../../services/apiService';
import {AdminOrder} from './adminData';

export type DynamicOrderFilterItem = {
  id: string;
  label: string;
  categoryKey: string;
  productTitle?: string;
};

export type FilterOption = {
  id: string;
  code?: string;
  label: string;
};

export const fetchDynamicOrderFilterItems = async (): Promise<
  DynamicOrderFilterItem[]
> => {
  try {
    const res = await apiService.get('/admin/order-filter-items');
    const list = res.data?.data;
    if (!Array.isArray(list)) {
      return [];
    }
    return list
      .filter((x: any) => x && x.id && x.label)
      .map((x: any) => ({
        id: String(x.id),
        label: String(x.label),
        categoryKey: String(x.categoryKey || ''),
        productTitle: x.productTitle ? String(x.productTitle) : undefined,
      }));
  } catch {
    return [];
  }
};

export const isTemplePrathistaYantraOrder = (order: {
  orderNo?: string;
  orderType?: string;
  product?: string;
  remarks?: string;
}): boolean => {
  const num = String(order.orderNo || '')
    .replace(/^#/, '')
    .toUpperCase();
  const type = String(order.orderType || '').toUpperCase();
  const prod = String(order.product || '').toLowerCase();
  return (
    type === 'TEMPLE_PRATHISTA_YANTRA' ||
    num.startsWith('TPY') ||
    prod.includes('temple prathista')
  );
};

export const matchesDynamicItemFilter = (
  order: AdminOrder,
  filterId: string,
): boolean => {
  if (!filterId || filterId === 'ALL') {
    return true;
  }
  if (filterId === 'REWARD') {
    return order.orderGroup === 'reward';
  }
  const num = String(order.orderNo || '').toUpperCase();
  const cleanNum = num.replace(/^#/, '');
  const prod = String(order.product || '').toLowerCase();
  const type = String(order.orderType || '').toUpperCase();
  const remarks = String(order.remarks || '').toLowerCase();

  if (filterId === 'TPY') {
    return isTemplePrathistaYantraOrder(order);
  }
  if (filterId.startsWith('HUB_PROD:')) {
    const rest = filterId.slice('HUB_PROD:'.length);
    const sep = rest.indexOf(':');
    const catKey = (sep >= 0 ? rest.slice(0, sep) : rest).toUpperCase();
    const titleNeedle = (sep >= 0 ? rest.slice(sep + 1) : '')
      .trim()
      .toLowerCase();
    const matchesKey =
      !catKey || type === catKey || cleanNum.startsWith('SV');
    if (!matchesKey) {
      return false;
    }
    if (!titleNeedle) {
      return type === catKey;
    }
    return (
      prod === titleNeedle ||
      prod.includes(titleNeedle) ||
      remarks.includes(titleNeedle)
    );
  }
  if (filterId.startsWith('HUB_CAT:')) {
    const catKey = filterId.slice('HUB_CAT:'.length).toUpperCase();
    return Boolean(catKey && type === catKey);
  }
  if (filterId === 'RK') {
    return (
      cleanNum.startsWith('RK') ||
      num.includes('RK') ||
      type === 'RAMAKOTI_BOOKS' ||
      type.includes('RAMAKOTI') ||
      prod.includes('ramakoti') ||
      remarks.includes('ramakoti')
    );
  }
  if (filterId === 'BP') {
    return (
      cleanNum.startsWith('BP') ||
      num.includes('BP') ||
      type === 'BIRAVA_PENDANT' ||
      type.includes('BIRAVA') ||
      type.includes('PENDANT') ||
      prod.includes('birava') ||
      prod.includes('bhirava') ||
      prod.includes('pendant') ||
      prod.includes('pendent') ||
      remarks.includes('birava') ||
      remarks.includes('bhirava') ||
      remarks.includes('pendant')
    );
  }
  if (filterId === 'SK') {
    return (
      cleanNum.startsWith('SK') ||
      type === 'SHIVAKOTI_BOOKS' ||
      type.includes('SHIVAKOTI') ||
      prod.includes('shivakoti') ||
      prod.includes('siva koti') ||
      prod.includes('sivakoti') ||
      remarks.includes('shivakoti') ||
      remarks.includes('siva koti') ||
      remarks.includes('sivakoti')
    );
  }
  if (filterId === 'PB') {
    return (
      cleanNum.startsWith('PB') ||
      cleanNum.startsWith('GM') ||
      type === 'GOU_MAYA_BHASMA' ||
      type.includes('GOU_MAYA') ||
      prod.includes('gou maya') ||
      prod.includes('goumaya') ||
      prod.includes('pooja bhasmam') ||
      prod.includes('pooja bhasma') ||
      remarks.includes('gou maya') ||
      remarks.includes('pooja bhasmam')
    );
  }
  if (filterId === 'HB') {
    if (
      type === 'GOU_MAYA_BHASMA' ||
      prod.includes('gou maya') ||
      prod.includes('goumaya') ||
      prod.includes('pooja bhasmam') ||
      prod.includes('pooja bhasma') ||
      cleanNum.startsWith('PB') ||
      cleanNum.startsWith('GM')
    ) {
      return false;
    }
    return (
      cleanNum.startsWith('HB') ||
      type === 'HOMA_BHASMA' ||
      (prod.includes('homa') && prod.includes('bhasma')) ||
      (remarks.includes('homa') && remarks.includes('bhasma'))
    );
  }
  if (filterId === 'YT') {
    if (isTemplePrathistaYantraOrder(order)) {
      return false;
    }
    return (
      cleanNum.startsWith('YT') ||
      type === 'YANTRAS' ||
      type.includes('YANTRA') ||
      prod.includes('yantra') ||
      remarks.includes('yantra')
    );
  }
  if (filterId === 'BL') {
    if (
      type === 'GOU_MAYA_BHASMA' ||
      type === 'HOMA_BHASMA' ||
      type === 'RAMAKOTI_BOOKS' ||
      type === 'SHIVAKOTI_BOOKS' ||
      type === 'BIRAVA_PENDANT' ||
      type === 'YANTRAS' ||
      type === 'TEMPLE_PRATHISTA_YANTRA' ||
      prod.includes('pooja bhasmam') ||
      prod.includes('pooja bhasma') ||
      prod.includes('yantra') ||
      (prod.includes('homa') && prod.includes('bhasma'))
    ) {
      return false;
    }
    return (
      cleanNum.startsWith('BL') ||
      num.includes('BL-') ||
      type === 'BANA_LINGAM' ||
      type.includes('LINGAM') ||
      prod.includes('baana') ||
      prod.includes('banalingam') ||
      prod.includes('lingam') ||
      remarks.includes('baanalingam') ||
      remarks.includes('banalingam')
    );
  }
  return true;
};
