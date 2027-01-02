import {Alert} from 'react-native';

import type {TranslationKey} from '../i18n/en';

type Translate = (key: TranslationKey) => string;

// Letters and digits of non-Latin scripts (Telugu, Hindi, Tamil, Arabic, CJK, …),
// emoji surrogate pairs / misc symbols, and HTML angle brackets.
const NON_ENGLISH_SCRIPT =
  /[\u0370-\u1DFF\u1F00-\u1FFF\u2600-\u27BF\u2C80-\u2DFF\u2E80-\uA71F\uA800-\uD7FF\uF900-\uFDFF\uFE70-\uFEFF\uFF66-\uFFDC]|[\uD800-\uDFFF]|[<>]/;

export const isEnglishAddress = (value: unknown): boolean =>
  !NON_ENGLISH_SCRIPT.test(String(value ?? ''));

/** Shows an error and returns false when any part is not in English. */
export const ensureEnglishAddress = (
  t: Translate,
  ...parts: unknown[]
): boolean => {
  if (parts.every(isEnglishAddress)) {
    return true;
  }
  Alert.alert(t('alertAddressEnglishOnly'), t('addressEnglishOnlyError'), [
    {text: t('ok') || 'OK'},
  ]);
  return false;
};
