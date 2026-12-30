/**
 * Nithya Homam dakshina, every month, by the IST day-of-month the devotee pays:
 *   Days 1-10  -> Rs 500
 *   Days 11-20 -> Rs 300
 *   Days 21-25 -> Rs 200
 *   Days 26+   -> Rs 500, counted as next month's payment.
 * The server locks the Razorpay order amount to this value.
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

const istIsoDate = (value?: Date | null) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value ?? new Date());

const istDayOfMonth = (value?: Date | null) => {
  const [, , day] = istIsoDate(value).split('-').map(Number);
  return day;
};

export const isNithyaHomamNote = (note: string) =>
  /nithya\s*homam|nitya\s*homam/i.test(String(note || ''));

/** Dakshina in rupees for the IST payment date (defaults to now). */
export const getNithyaHomamDakshina = (value?: Date | null) => {
  const day = istDayOfMonth(value);
  const slab = NITHYA_HOMAM_SLABS.find(
    item => day >= item.fromDay && day <= item.toDay,
  );
  return slab ? slab.amount : NITHYA_HOMAM_SLABS[0].amount;
};
