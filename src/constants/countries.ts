import countries from 'world-countries';

import {CALLING_CODES} from './callingCodes';

export interface CountryItem {
  name: string;
  code: string;
  callingCode: string;
  flag: string;
}

const callingCodeFor = (country: {
  cca2: string;
  idd?: {root?: string; suffixes?: string[]};
}): string => {
  const mapped = CALLING_CODES[country.cca2];
  if (mapped) {
    return `+${mapped}`;
  }
  const root = String(country.idd?.root || '').replace(/\D/g, '');
  const suffixes = country.idd?.suffixes || [];
  if (!root) {
    return '';
  }
  // Shared roots such as +1 and +7 are the country code. A single suffix is
  // only part of the country code when that country has its own assignment.
  if (suffixes.length !== 1 || root === '1' || root === '7') {
    return `+${root}`;
  }
  return `+${root}${String(suffixes[0] || '').replace(/\D/g, '')}`;
};

const countryList: CountryItem[] = countries
  .map(country => ({
    name: country.name.common,
    code: country.cca2,
    callingCode: callingCodeFor(country),
    flag: country.flag,
  }))
  .filter(item => item.callingCode !== '')
  .sort((a, b) => a.name.localeCompare(b.name));

export default countryList;
