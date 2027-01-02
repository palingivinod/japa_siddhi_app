export const isEmail = (
  email: string,
): boolean => {
  const value = String(email || '').trim();
  if (!value || value.length > 254) {
    return false;
  }
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/.test(
    value,
  );
};

/** Mobile numbers are mandatory and must be exactly this many digits. */
export const MOBILE_DIGITS = 10;

export const digitsOnly = (
  value: string,
): string => {
  return String(value || '').replace(/\D/g, '');
};

export const isMobile = (
  mobile: string,
): boolean => {
  return /^[0-9]{10}$/.test(mobile);
};