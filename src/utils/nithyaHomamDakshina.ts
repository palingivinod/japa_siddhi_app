import {istIsoDate} from './dateUtils';

/**
 * Nithya Homam dakshina, every month, by the IST day-of-month the devotee pays:
 *   Days 1-10  -> Rs 500
 *   Days 11-20 -> Rs 300
 *   Days 21-25 -> Rs 200
 *   Days 26+   -> Rs 100
 * Keep in sync with JapaSiddhi-Backend/src/modules/payments/nithyaHomamDakshina.ts
 * (the server locks the Razorpay amount to the same rule).
 */
export const NITHYA_HOMAM_SLABS: ReadonlyArray<{
  fromDay: number;
  toDay: number;
  amount: number;
}> = [
  {fromDay: 1, toDay: 10, amount: 500},
  {fromDay: 11, toDay: 20, amount: 300},
  {fromDay: 21, toDay: 25, amount: 200},
  {fromDay: 26, toDay: 31, amount: 100},
];

const istDayOfMonth = (value?: Date | null) => {
  const [, , day] = istIsoDate(value).split('-').map(Number);
  return day;
};

/** Dakshina in rupees for the IST payment date (defaults to now). */
export const getNithyaHomamDakshina = (value?: Date | null) => {
  const day = istDayOfMonth(value);
  const slab = NITHYA_HOMAM_SLABS.find(
    item => day >= item.fromDay && day <= item.toDay,
  );
  return slab ? slab.amount : NITHYA_HOMAM_SLABS[0].amount;
};
