import { Alert } from 'react-native';
import {openWebLink} from './openWebLink';
import {translateNow} from '../i18n';

const COORDS_RE =
  /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/**
 * Turns an admin-entered location into a URL: links are used as-is (adding
 * https:// when missing), "lat, lng" pairs and plain text become a Google Maps
 * search.
 */
export const locationToUrl = (raw?: string | null): string => {
  const value = String(raw || '').trim();
  if (!value) {
    return '';
  }
  if (/^(https?|geo):/i.test(value)) {
    return value;
  }
  if (/^(www\.|maps\.|goo\.gl\/|maps\.app\.goo\.gl\/)/i.test(value)) {
    return `https://${value}`;
  }
  const coords = value.match(COORDS_RE);
  if (coords) {
    const lat = Number(coords[1]);
    const lng = Number(coords[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    }
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    value,
  )}`;
};

export const openLocation = (raw?: string | null) => {
  const url = locationToUrl(raw);
  if (!url) {
    return;
  }
  openWebLink(url).catch(() => {
    Alert.alert(translateNow('alertLocationUnavailable'), 'Unable to open this location.');
  });
};
