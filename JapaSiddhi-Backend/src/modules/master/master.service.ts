import masterRepository from './master.repository';
import AppError from '../../utils/appError';

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b[a-z]/g, letter => letter.toUpperCase());

/** Clean locality / district labels for the city field. */
const cleanCityName = (raw: string) => {
  let value = String(raw || '').trim();
  if (!value) {
    return '';
  }
  value = value
    .replace(/\bSpsr\b/gi, '')
    .replace(/\bSri Potti Sriramulu\b/gi, '')
    // Drop India Post office-type suffixes: "Araku RS" → "Araku".
    .replace(/\b(S\.?O\.?|B\.?O\.?|H\.?O\.?|R\.?S\.?|G\.?P\.?O\.?)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return titleCase(value);
};

/**
 * City for DTDC / forms = post-office locality when available.
 * Using District first wrongly mapped 531151 → Visakhapatnam instead of Araku.
 */
const cityFromPostalOffice = (office: {
  Name?: string;
  District?: string;
  name?: string;
  district?: string;
}) =>
  cleanCityName(String(office.Name || office.name || '').trim()) ||
  cleanCityName(String(office.District || office.district || '').trim());

type PostalLookup = {
  Status?: string;
  PostOffice?: Array<{
    Name?: string;
    District?: string;
    State?: string;
  }> | null;
};

type ResolvedPin = {
  stateName: string;
  cityName: string;
  /** Every place under this PIN, default first. */
  places?: string[];
};

const uniquePlaces = (names: string[]) => {
  const seen = new Set<string>();
  return names.filter(name => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

const fetchWithTimeout = async (url: string, ms = 8000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {signal: controller.signal});
  } finally {
    clearTimeout(timer);
  }
};

/** Primary: third-party India Post mirror (can go down). */
const lookupFromPostalPincodeIn = async (
  code: string,
): Promise<ResolvedPin | null> => {
  try {
    const response = await fetchWithTimeout(
      `https://api.postalpincode.in/pincode/${code}`,
    );
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as PostalLookup[];
    const office = body?.[0]?.PostOffice?.[0];
    if (!office || String(body?.[0]?.Status || '') !== 'Success') {
      return null;
    }
    const stateName = titleCase(String(office.State || '').trim());
    const cityName = cityFromPostalOffice(office);
    if (!stateName || !cityName) {
      return null;
    }
    const places = uniquePlaces([
      cityName,
      ...(body[0].PostOffice || []).map(cityFromPostalOffice),
    ]);
    return {stateName, cityName, places};
  } catch (err) {
    console.warn('Primary pincode API failed', code, err);
    return null;
  }
};

/**
 * Fallback: directory based on All India Pincode Directory (data.gov.in source).
 * Used when api.postalpincode.in is down or missing a PIN.
 */
const lookupFromDharunFallback = async (
  code: string,
): Promise<ResolvedPin | null> => {
  try {
    const response = await fetchWithTimeout(
      `https://api.dharun.dev/v1/pincode/${code}`,
    );
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as {
      data?: {
        state?: string;
        district?: string;
        offices?: Array<{district?: string; state?: string; name?: string}>;
      };
    };
    const data = body?.data;
    if (!data) {
      return null;
    }
    const office = data.offices?.[0];
    const stateName = titleCase(
      String(data.state || office?.state || '').trim(),
    );
    const cityName =
      cityFromPostalOffice(office || {}) ||
      cleanCityName(String(data.district || '').trim());
    if (!stateName || !cityName) {
      return null;
    }
    const places = uniquePlaces([
      cityName,
      ...(data.offices || []).map(cityFromPostalOffice),
    ]);
    return {stateName, cityName, places};
  } catch (err) {
    console.warn('Fallback pincode API failed', code, err);
    return null;
  }
};

/** Known PINs where the first post office in the directory is not the town name. */
const PIN_CITY_OVERRIDES: Record<string, ResolvedPin> = {
  '534211': {stateName: 'Andhra Pradesh', cityName: 'Tanuku'},
};

const resolvePin = async (code: string): Promise<ResolvedPin | null> =>
  PIN_CITY_OVERRIDES[code] ||
  (await lookupFromPostalPincodeIn(code)) ||
  (await lookupFromDharunFallback(code));

const resolvedPinCache = new Map<string, ResolvedPin>();

const lookupDirectory = async (code: string) =>
  (await lookupFromPostalPincodeIn(code)) || (await lookupFromDharunFallback(code));

/** Default place plus every other place under the PIN. */
const resolvePinWithPlaces = async (code: string): Promise<ResolvedPin | null> => {
  const hit = resolvedPinCache.get(code);
  if (hit) {
    return hit;
  }
  const override = PIN_CITY_OVERRIDES[code];
  const directory = await lookupDirectory(code);
  const base = override || directory;
  if (!base) {
    return null;
  }
  const resolved = {
    stateName: base.stateName,
    cityName: base.cityName,
    places: uniquePlaces([base.cityName, ...(directory?.places || [])]),
  };
  if (directory) {
    if (resolvedPinCache.size > 5000) {
      resolvedPinCache.clear();
    }
    resolvedPinCache.set(code, resolved);
  }
  return resolved;
};

/** City from an address saved as "street, city, state, 123456". */
export const cityFromSavedAddress = (address: string) => {
  const parts = String(address || '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  return parts.length >= 3 && /^\d{6}$/.test(parts[parts.length - 1])
    ? parts[parts.length - 3]
    : '';
};

/** In-memory pincode → city cache for read-only admin display lookups. */
const pinCityCache = new Map<string, {city: string; at: number}>();
const PIN_MISS_TTL_MS = 10 * 60 * 1000;

class MasterService {
  /**
   * Read-only pincode → city name for display (e.g. admin cards).
   * Unlike lookupPincode it never creates states/cities rows.
   * Successful results are cached for the life of the process; misses are
   * cached for 10 minutes. Returns '' when the PIN cannot be resolved.
   */
  async peekPincodeCity(pin: string): Promise<string> {
    const code = String(pin || '').replace(/\D/g, '');
    if (!/^[0-9]{6}$/.test(code)) {
      return '';
    }
    const hit = pinCityCache.get(code);
    if (hit && (hit.city || Date.now() - hit.at < PIN_MISS_TTL_MS)) {
      return hit.city;
    }
    const resolved = await resolvePin(code);
    const city = resolved?.cityName || '';
    pinCityCache.set(code, {city, at: Date.now()});
    return city;
  }

  async getCountries() {
    return masterRepository.getCountries();
  }

  async getStates(countryId: number) {
    return masterRepository.getStates(countryId);
  }

  async getCities(stateId: number) {
    return masterRepository.getCities(stateId);
  }

  /** `place` is honoured only when it is one of this PIN's places. */
  async lookupPincode(pin: string, place?: string) {
    const code = String(pin || '').replace(/\D/g, '').slice(0, 6);
    if (!/^[0-9]{6}$/.test(code)) {
      throw new AppError('Enter a 6-digit PIN code.', 400);
    }

    const resolved = await resolvePinWithPlaces(code);

    if (!resolved) {
      throw new AppError('Could not find that PIN code.', 400);
    }

    const places = resolved.places || [resolved.cityName];
    const wanted = String(place || '').trim().toLowerCase();
    const stateName = resolved.stateName;
    const cityName =
      (wanted && places.find(name => name.toLowerCase() === wanted)) ||
      resolved.cityName;
    const countryId = await masterRepository.findIndiaId();
    const state = await masterRepository.findOrCreateState(countryId, stateName);
    const city = await masterRepository.findOrCreateCity(
      countryId,
      state.id,
      cityName,
      code,
    );
    if (!state.id || !city.id) {
      throw new AppError('Could not find that PIN code.', 400);
    }
    return {
      pinCode: code,
      countryId,
      stateId: state.id,
      stateName: state.name,
      cityId: city.id,
      cityName: city.name,
      places,
    };
  }

  async getLanguages() {
    try {
      return await masterRepository.getLanguages();
    } catch (error) {
      console.warn('Languages database unavailable, using Node fallback data.');
      return [
        {id: 1, code: 'en', name: 'English', nativeName: 'English', isActive: 1},
        {id: 2, code: 'te', name: 'Telugu', nativeName: 'తెలుగు', isActive: 1},
        {id: 3, code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', isActive: 1},
        {id: 4, code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', isActive: 1},
        {id: 5, code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', isActive: 1},
      ];
    }
  }
}

export default new MasterService();
