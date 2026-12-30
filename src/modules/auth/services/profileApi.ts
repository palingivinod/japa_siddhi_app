import apiService from '../../../services/apiService';
import {PickedPhoto, isRemotePhoto} from '../../../services/profilePhoto';
import {resolveProfilePhone} from '../../../utils/profilePhone';

export interface CompleteProfileRequest {
  fullName: string;
  email?: string;
  phoneNumber: string;
  mobileCountryCode?: string;
  mobileNumber?: string;
  gender:
    | 'Male'
    | 'Female'
    | 'Other'
    | 'Prefer Not To Say';
  dob?: string;
  countryId?: number;
  stateId?: number;
  cityId?: number;
  languageId?: number;
  address?: string;
  postalCode?: string;
  maritalStatus?: 'Bachelor' | 'Married';
  spouseName?: string;
  spouseDob?: string;
  anniversaryDate?: string;
  gothram?: string;
  nakshatram?: string;
  region?: string;
  profileImage?: string | null;
}

export interface UpdateProfileRequest {
  mobileNumber?: string;
  mobileCountryCode?: string;
  gender?: string;
  dateOfBirth?: string;
  countryId?: number;
  stateId?: number;
  cityId?: number;
  preferredLanguageId?: number;
  address?: string;
  postalCode?: string;
  maritalStatus?: 'Bachelor' | 'Married';
  spouseName?: string;
  spouseDob?: string;
  anniversaryDate?: string;
  gothram?: string;
  nakshatram?: string;
  region?: string;
}

const isPlaceholderMobile = (
  firebaseUid?: string | null,
  mobileNumber?: string | null,
): boolean => {
  if (!mobileNumber) {
    return false;
  }
  const cleanMobile = String(mobileNumber).replace(/\D/g, '');
  if (!cleanMobile || cleanMobile === '0000000000' || cleanMobile === '9999999999') {
    return true;
  }
  if (!firebaseUid) {
    return false;
  }
  const digits = Array.from(firebaseUid)
    .map(ch => (/\d/.test(ch) ? ch : String(ch.charCodeAt(0) % 10)))
    .join('')
    .replace(/\D/g, '');
  const generated = (`9${digits}0000000000`).slice(0, 10);
  return cleanMobile === generated;
};

export const mapProfile = (data: any) => {
  if (!data) {
    return null;
  }

  const firebaseUid = data.firebaseUid ?? data.firebase_uid ?? '';
  const resolvedPhone = resolveProfilePhone(data);
  const mobileCountryCode = resolvedPhone.countryCode || '91';
  // Placeholder / generated mobiles are treated as missing so the profile gate asks again.
  const mobileNumber = isPlaceholderMobile(firebaseUid, resolvedPhone.mobile)
    ? ''
    : resolvedPhone.mobile;

  return {
    id: data.id,
    fullName: data.fullName ?? data.full_name ?? 'Devotee',
    mobileNumber,
    mobileCountryCode,
    email: data.email ?? '',
    gender: data.gender ?? '',
    dateOfBirth: data.dateOfBirth ?? data.date_of_birth ?? '',
    countryId: data.countryId ?? data.country_id ?? null,
    stateId: data.stateId ?? data.state_id ?? null,
    cityId: data.cityId ?? data.city_id ?? null,
    preferredLanguageId:
      data.preferredLanguageId ?? data.preferred_language_id ?? null,
    cityName: data.cityName ?? data.city_name ?? '',
    stateName: data.stateName ?? data.state_name ?? '',
    countryName: data.countryName ?? data.country_name ?? '',
    preferredLanguageName:
      data.preferredLanguageName ?? data.preferred_language_name ?? '',
    address: data.address ?? '',
    postalCode: data.postalCode ?? data.postal_code ?? data.pinCode ?? '',
    pinCode: data.postalCode ?? data.postal_code ?? data.pinCode ?? '',
    maritalStatus: data.maritalStatus ?? data.marital_status ?? '',
    spouseName: data.spouseName ?? data.spouse_name ?? '',
    spouseDob: data.spouseDob ?? data.spouse_dob ?? '',
    anniversaryDate: data.anniversaryDate ?? data.anniversary_date ?? '',
    gothram: data.gothram ?? '',
    nakshatram: data.nakshatram ?? '',
    region: data.region ?? '',
    profilePhoto: data.profilePhoto ?? data.profile_photo ?? data.profileImage ?? null,
    profileImage: data.profilePhoto ?? data.profile_photo ?? data.profileImage ?? null,
    profileCompleted: data.profileCompleted ?? data.profile_completed,
  };
};

const pinLookups = new Map<string, Promise<any>>();

/** The saved city when it is one of this PIN's places, else the default. */
export const savedPinPlace = (found: any, saved: unknown): string => {
  const wanted = String(saved || '').trim().toLowerCase();
  const places: string[] = Array.isArray(found?.places) ? found.places : [];
  return (
    (wanted && places.find(name => String(name).toLowerCase() === wanted)) ||
    String(found?.cityName || '')
  );
};

class ProfileApi {
  async getLanguages() {
    const response = await apiService.get('/master/languages');
    return response.data.data;
  }

  async getCountries() {
    const response = await apiService.get('/master/countries');
    return response.data.data;
  }

  async getStates(countryCode: string) {
    const countries = await this.getCountries();
    const country = countries?.find(
      (item: {isoCode?: string; code?: string}) =>
        item.isoCode === countryCode || item.code === countryCode,
    );

    if (!country?.id) {
      return [];
    }

    const response = await apiService.get(`/master/states/${country.id}`);
    return response.data.data;
  }

  async getCities(stateId: number) {
    const response = await apiService.get(`/master/cities/${stateId}`);
    return response.data.data;
  }

  async getProfile() {
    try {
      const response = await apiService.get('/profile');
      return mapProfile(response.data.data);
    } catch (error: any) {
      const status = error?.response?.status;
      const message = error?.response?.data?.message;
      if (
        status === 401 ||
        message === 'Authorization token missing.' ||
        message === 'Invalid token.'
      ) {
        throw error;
      }
      const response = await apiService.get('/auth/profile');
      return mapProfile(response.data.data);
    }
  }

  async register(data: CompleteProfileRequest & {
    mobileCountryCode: string;
    mobileNumber: string;
    password?: string;
    firebaseToken?: string;
    firebaseUid?: string;
    authProvider?: string;
  }) {
    const response = await apiService.post('/auth/register', {
      mobileCountryCode: data.mobileCountryCode,
      mobileNumber: data.mobileNumber,
      fullName: data.fullName,
      email: data.email,
      password: data.password || undefined,
      firebaseToken: data.firebaseToken || undefined,
      firebaseUid: data.firebaseUid || undefined,
      authProvider: data.authProvider || undefined,
      provider: data.authProvider || undefined,
      gender: data.gender,
      dateOfBirth: data.dob,
      dob: data.dob,
      countryId: data.countryId || 1,
      stateId: data.stateId || undefined,
      cityId: data.cityId || undefined,
      preferredLanguageId: data.languageId || 1,
      languageId: data.languageId || 1,
      address: data.address,
      postalCode: data.postalCode,
      pinCode: data.postalCode,
      maritalStatus: data.maritalStatus,
      spouseName: data.spouseName,
      spouseDob: data.spouseDob,
      anniversaryDate: data.anniversaryDate,
      gothram: data.gothram,
      nakshatram: data.nakshatram,
      region: data.region,
      profilePhoto: isRemotePhoto(data.profileImage) ? data.profileImage : undefined,
      profileImage: isRemotePhoto(data.profileImage) ? data.profileImage : undefined,
      deviceType: 'ANDROID',
    });
    return response.data;
  }

  async completeProfile(data: CompleteProfileRequest) {
    const phoneDigits = String(data.phoneNumber || '').replace(/\D/g, '');
    const explicitCountry = String(data.mobileCountryCode || '').replace(/\D/g, '');
    const explicitMobile = String(data.mobileNumber || '').replace(/\D/g, '');
    const mobileNumber =
      explicitMobile ||
      (explicitCountry && phoneDigits.startsWith(explicitCountry)
        ? phoneDigits.slice(explicitCountry.length)
        : phoneDigits.length > 10
          ? phoneDigits.slice(-10)
          : phoneDigits);
    const mobileCountryCode =
      explicitCountry ||
      (phoneDigits.length > mobileNumber.length
        ? phoneDigits.slice(0, phoneDigits.length - mobileNumber.length)
        : '91');
    const response = await apiService.post('/auth/complete-profile', {
      fullName: data.fullName,
      email: data.email,
      gender: data.gender,
      dateOfBirth: data.dob,
      dob: data.dob,
      phoneNumber: data.phoneNumber,
      mobileNumber,
      mobileCountryCode,
      countryId: data.countryId || 1,
      stateId: data.stateId || undefined,
      cityId: data.cityId || undefined,
      preferredLanguageId: data.languageId || 1,
      languageId: data.languageId || 1,
      address: data.address,
      postalCode: data.postalCode,
      pinCode: data.postalCode,
      maritalStatus: data.maritalStatus,
      spouseName: data.spouseName,
      spouseDob: data.spouseDob,
      anniversaryDate: data.anniversaryDate,
      gothram: data.gothram,
      nakshatram: data.nakshatram,
      region: data.region,
      profilePhoto: isRemotePhoto(data.profileImage) ? data.profileImage : undefined,
      profileImage: isRemotePhoto(data.profileImage) ? data.profileImage : undefined,
    });
    return response.data;
  }

  async lookupPin(pin: string, place?: string): Promise<any> {
    const key = `${pin}|${place || ''}`;
    const cached = pinLookups.get(key);
    if (cached) {
      return cached;
    }
    const request = apiService
      .get(`/master/pincode/${pin}`, place ? {params: {place}} : undefined)
      .then(response => response.data?.data)
      .catch(error => {
        pinLookups.delete(key);
        throw error;
      });
    pinLookups.set(key, request);
    return request;
  }

  async uploadPhoto(photo: PickedPhoto) {
    const formData = new FormData();
    formData.append('photo', {
      uri: photo.uri,
      type: photo.type || 'image/jpeg',
      name: photo.fileName || 'profile.jpg',
    } as any);
    const response = await apiService.post('/profile/photo', formData);
    return mapProfile(response.data.data);
  }

  async updateProfile(data: UpdateProfileRequest) {
    const response = await apiService.put('/profile', data);
    const payload = response.data?.data;
    return mapProfile(payload?.profile ?? payload);
  }

  async deleteAccount() {
    const response = await apiService.delete('/auth/account');
    return response.data;
  }
}

export default new ProfileApi();
