import {istIsoDate} from './dateUtils';

/**
 * Nithya Homam dakshina, every month, by the IST day-of-month the devotee pays:
 *   Days 1-10  -> Rs 500
 *   Days 11-20 -> Rs 300
 *   Days 21-25 -> Rs 200
 *   Days 26+   -> Rs 500, counted as next month's payment.
 *     Next payment date is the 1st of the month after next
 *     (26-31 December -> 1 February, 26-31 January -> 1 March).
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
  {fromDay: 26, toDay: 31, amount: 500},
];

export const NITHYA_HOMAM_MONTH_KEYS = [
  'monthJan',
  'monthFeb',
  'monthMar',
  'monthApr',
  'monthMay',
  'monthJun',
  'monthJul',
  'monthAug',
  'monthSep',
  'monthOct',
  'monthNov',
  'monthDec',
] as const;

export const getNithyaHomamIstDay = (value?: Date | null) => {
  const [, , day] = istIsoDate(value).split('-').map(Number);
  return day;
};

/** 0-based month index of the next payment date for a 26th-onwards enrollment. */
export const getNithyaHomamNextPaymentMonthIndex = (value?: Date | null) => {
  const [, month] = istIsoDate(value).split('-').map(Number);
  return (month + 1) % 12;
};

/** Dakshina in rupees for the IST payment date (defaults to now). */
export const getNithyaHomamDakshina = (value?: Date | null) => {
  const day = getNithyaHomamIstDay(value);
  const slab = NITHYA_HOMAM_SLABS.find(
    item => day >= item.fromDay && day <= item.toDay,
  );
  return slab ? slab.amount : NITHYA_HOMAM_SLABS[0].amount;
};
