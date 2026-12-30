import countryList, {CountryItem} from '../constants/countries';
import {MAIN_COUNTRY_FOR_CALLING_CODE} from '../constants/callingCodes';
import {digitsOnly, MOBILE_DIGITS} from './validators';

const defaultIndia: CountryItem =
  countryList.find(c => c.code === 'IN') || {
    name: 'India',
    code: 'IN',
    callingCode: '+91',
    flag: '🇮🇳',
  };

export const resolveCallingCountry = (
  countryCodeOrCalling?: string | null,
): CountryItem => {
  const raw = String(countryCodeOrCalling || '').replace(/\D/g, '') || '91';
  const mainCode = MAIN_COUNTRY_FOR_CALLING_CODE[raw];
  const match =
    (mainCode
      ? countryList.find(item => item.code === mainCode)
      : undefined) ||
    countryList.find(
      item => item.callingCode.replace(/\D/g, '') === raw,
    ) ||
    countryList.find(item => item.code === 'IN') ||
    defaultIndia;
  return match;
};

export const nationalMobileMaxLength = (callingCode?: string | null): number => {
  const code = String(callingCode || '').replace(/\D/g, '') || '91';
  // India and NANP (+1) national numbers are 10 digits, including the area code.
  if (code === '91' || code === '1') {
    return MOBILE_DIGITS;
  }
  return 15;
};

export const resolveProfilePhone = (
  profile?: any,
  stored?: any,
): {countryCode: string; mobile: string; country: CountryItem} => {
  const countryCode =
    String(
      profile?.mobileCountryCode ||
        stored?.mobileCountryCode ||
        stored?.mobile_country_code ||
        '91',
    ).replace(/\D/g, '') || '91';

  const raw =
    profile?.mobileNumber ||
    stored?.mobileNumber ||
    stored?.mobile_number ||
    stored?.phoneNumber ||
    stored?.phone_number ||
    stored?.phone ||
    '';
  const digits = digitsOnly(String(raw || ''));
  let mobile = digits;

  // Country calling code (+91) is separate from the local number.
  // Never strip leading "91" from a valid 10-digit Indian mobile
  // (e.g. 9154835659 must stay 9154835659, not 54835659).
  if (countryCode === '91') {
    if (digits.length === MOBILE_DIGITS) {
      // Keep full 10 digits even when they begin with 91.
      mobile = digits;
    } else if (
      digits.startsWith('91') &&
      digits.length >= 2 + MOBILE_DIGITS
    ) {
      // Stored as 91XXXXXXXXXX (12+) — drop country prefix only.
      const stripped = digits.slice(2);
      mobile =
        stripped.length === MOBILE_DIGITS
          ? stripped
          : stripped.slice(-MOBILE_DIGITS);
    } else if (digits.length > MOBILE_DIGITS) {
      mobile = digits.slice(-MOBILE_DIGITS);
    } else {
      mobile = digits;
    }
  } else if (
    digits.startsWith(countryCode) &&
    digits.length >= countryCode.length + MOBILE_DIGITS
  ) {
    const stripped = digits.slice(countryCode.length);
    // Keep original if stripping would leave an implausibly short number.
    mobile = stripped.length >= 6 ? stripped : digits;
  }

  return {
    countryCode,
    mobile,
    country: resolveCallingCountry(countryCode),
  };
};

export const isValidProfileMobile = (
  countryCode: string,
  mobile: string,
): boolean => {
  const code = String(countryCode || '').replace(/\D/g, '') || '91';
  const digits = digitsOnly(String(mobile || ''));
  if (!digits || /^0+$/.test(digits)) {
    return false;
  }
  if (code === '91') {
    return digits.length === MOBILE_DIGITS && /^[6-9]/.test(digits);
  }
  // +1 is the country code. The 10-digit national number must include the area code.
  if (code === '1') {
    return digits.length === MOBILE_DIGITS && /^[2-9]/.test(digits);
  }
  return digits.length >= 6 && digits.length <= 15;
};
