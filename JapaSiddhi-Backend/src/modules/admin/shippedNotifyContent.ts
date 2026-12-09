/**
 * Fixed in-app copy when an order is marked Shipped.
 * Photos by kind; one shared video for all.
 * Siva Koti includes full multi-language translation packs.
 */

export type ShippedOrderKind =
  | 'BAANALINGAM'
  | 'RAMAKOTI'
  | 'SHIVAKOTI'
  | 'HOMA_BHASMA'
  | 'GOU_MAYA_BHASMA'
  | 'BHIRAVA'
  | 'GENERIC';

export type ShippedNotifyLangFields = {
  title: string;
  message: string;
};

export type ShippedNotifyContent = {
  kind: ShippedOrderKind;
  title: string;
  message: string;
  /** Public https URL for in-app / push image. */
  imageUrl?: string;
  /** Public https URL for in-app / push video. */
  videoUrl?: string;
  /** Per-language title/message for inbox + push localization. */
  translations?: Record<string, ShippedNotifyLangFields>;
};

const SHARED_SHIPPED_VIDEO_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-photo-example.mp4';

/** Baanalingam collage (existing). */
const BAANALINGAM_IMAGE_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-photo-example.jpg';
/** Ramakoti books photo. */
const RAMAKOTI_IMAGE_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-ramakoti.jpg';
/** Siva Koti books photo. */
const SHIVAKOTI_IMAGE_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-shivakoti.jpg';
/** Bhirava pendant collage. */
const BHIRAVA_IMAGE_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-bhirava.jpg';
/** All other rewards / generic shipped photo. */
const REWARDS_IMAGE_URL =
  'https://japasiddhi.onrender.com/uploads/shipped/shipped-rewards.jpg';

const media = (imageUrl: string) => ({
  imageUrl,
  videoUrl: SHARED_SHIPPED_VIDEO_URL,
});

/** App languages used for notification packs. */
const SHIPPED_LANG_CODES = [
  'en',
  'te',
  'hi',
  'ta',
  'kn',
  'ml',
  'mr',
  'bn',
  'or',
] as const;

const SHIVAKOTI_TITLE_EN = 'Your Siva Koti books have been shipped';
const SHIVAKOTI_MESSAGE_EN =
  'After you receive them, please send us a photo of you with the Siva Koti books. This helps us confirm delivery.\n\nThank you for your devotion. 🙏';

/** Hand-authored Siva Koti shipped copy for every app language. */
const SHIVAKOTI_TRANSLATIONS: Record<string, ShippedNotifyLangFields> = {
  en: {
    title: SHIVAKOTI_TITLE_EN,
    message: SHIVAKOTI_MESSAGE_EN,
  },
  te: {
    title: 'మీ శివ కోటి పుస్తకాలు పంపబడ్డాయి',
    message:
      'మీకు అందిన తర్వాత, శివ కోటి పుస్తకాలతో మీ ఫోటో మాకు పంపండి. ఇది డెలివరీ నిర్ధారణకు సహాయపడుతుంది.\n\nమీ భక్తికి ధన్యవాదాలు. 🙏',
  },
  hi: {
    title: 'आपकी शिव कोटी पुस्तकें भेज दी गई हैं',
    message:
      'प्राप्त होने के बाद कृपया शिव कोटी पुस्तकों के साथ अपना फोटो हमें भेजें। इससे डिलीवरी की पुष्टि होती है।\n\nआपकी भक्ति के लिए धन्यवाद। 🙏',
  },
  ta: {
    title: 'உங்கள் சிவ கோடி புத்தகங்கள் அனுப்பப்பட்டுள்ளன',
    message:
      'பெற்ற பிறகு, சிவ கோடி புத்தகங்களுடன் உங்கள் புகைப்படத்தை எங்களுக்கு அனுப்புங்கள். இது டெலிவரியை உறுதிப்படுத்த உதவும்.\n\nஉங்கள் பக்திக்கு நன்றி. 🙏',
  },
  kn: {
    title: 'ನಿಮ್ಮ ಶಿವ ಕೋಟಿ ಪುಸ್ತಕಗಳನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ',
    message:
      'ಸ್ವೀಕರಿಸಿದ ನಂತರ, ಶಿವ ಕೋಟಿ ಪುಸ್ತಕಗಳೊಂದಿಗೆ ನಿಮ್ಮ ಫೋಟೋ ನಮಗೆ ಕಳುಹಿಸಿ. ಇದು ಡೆಲಿವರಿ ದೃಢೀಕರಿಸಲು ಸಹಾಯವಾಗುತ್ತದೆ.\n\nನಿಮ್ಮ ಭಕ್ತಿಗೆ ಧನ್ಯವಾದಗಳು. 🙏',
  },
  ml: {
    title: 'നിങ്ങളുടെ ശിവ കോടി പുസ്തകങ്ങൾ അയച്ചു',
    message:
      'ലഭിച്ച ശേഷം, ശിവ കോടി പുസ്തകങ്ങളോടൊപ്പം നിങ്ങളുടെ ഫോട്ടോ ഞങ്ങൾക്ക് അയയ്ക്കുക. ഇത് ഡെലിവറി സ്ഥിരീകരിക്കാൻ സഹായിക്കും.\n\nനിങ്ങളുടെ ഭക്തിക്ക് നന്ദി. 🙏',
  },
  mr: {
    title: 'तुमची शिव कोटी पुस्तके पाठवली आहेत',
    message:
      'मिळाल्यानंतर कृपया शिव कोटी पुस्तकांसोबत तुमचा फोटो आम्हाला पाठवा. यामुळे डिलिव्हरीची खात्री होते.\n\nतुमच्या भक्तीबद्दल धन्यवाद. 🙏',
  },
  bn: {
    title: 'আপনার শিব কোটি বই পাঠানো হয়েছে',
    message:
      'পাওয়ার পর অনুগ্রহ করে শিব কোটি বইয়ের সাথে আপনার ছবি আমাদের পাঠান। এতে ডেলিভারি নিশ্চিত হয়।\n\nআপনার ভক্তির জন্য ধন্যবাদ। 🙏',
  },
  or: {
    title: 'ଆପଣଙ୍କ ଶିବ କୋଟି ବହି ପଠାଯାଇଛି',
    message:
      'ପାଇବା ପରେ ଦୟାକରି ଶିବ କୋଟି ବହି ସହିତ ଆପଣଙ୍କ ଫଟୋ ଆମକୁ ପଠାନ୍ତୁ। ଏହା ଡେଲିଭରି ନିଶ୍ଚିତ କରିବାରେ ସାହାଯ୍ୟ କରେ।\n\nଆପଣଙ୍କ ଭକ୍ତି ପାଇଁ ଧନ୍ୟବାଦ। 🙏',
  },
};

const withEnglishFallbackPack = (
  title: string,
  message: string,
  pack?: Record<string, ShippedNotifyLangFields>,
): Record<string, ShippedNotifyLangFields> => {
  const out: Record<string, ShippedNotifyLangFields> = {};
  for (const code of SHIPPED_LANG_CODES) {
    out[code] = pack?.[code] || {title, message};
  }
  return out;
};

const CONTENT: Record<Exclude<ShippedOrderKind, 'GENERIC'>, ShippedNotifyContent> =
  {
    BAANALINGAM: {
      kind: 'BAANALINGAM',
      title: 'Your Baanalingam order has been shipped',
      message:
        'After you receive it, please send us a photo of you with the Baanalingam. This helps us confirm safe delivery.\n\nThank you for your devotion. 🙏',
      ...media(BAANALINGAM_IMAGE_URL),
    },
    RAMAKOTI: {
      kind: 'RAMAKOTI',
      title: 'Your Ramakoti books have been shipped',
      message:
        'After you receive them, please send us a photo of you with the Ramakoti books. This helps us confirm delivery.\n\nThank you for continuing your Ramakoti japa. 🙏',
      ...media(RAMAKOTI_IMAGE_URL),
    },
    SHIVAKOTI: {
      kind: 'SHIVAKOTI',
      title: SHIVAKOTI_TITLE_EN,
      message: SHIVAKOTI_MESSAGE_EN,
      ...media(SHIVAKOTI_IMAGE_URL),
      translations: withEnglishFallbackPack(
        SHIVAKOTI_TITLE_EN,
        SHIVAKOTI_MESSAGE_EN,
        SHIVAKOTI_TRANSLATIONS,
      ),
    },
    HOMA_BHASMA: {
      kind: 'HOMA_BHASMA',
      title: 'Your Homa Bhasmam order has been shipped',
      message:
        'After you receive it, please send us a photo of you with the Homa Bhasmam. This helps us confirm safe delivery.\n\nThank you. 🙏',
      ...media(REWARDS_IMAGE_URL),
    },
    GOU_MAYA_BHASMA: {
      kind: 'GOU_MAYA_BHASMA',
      title: 'Your Pooja Bhasmam order has been shipped',
      message:
        'After you receive it, please send us a photo of you with the Pooja Bhasmam. This helps us confirm safe delivery.\n\nThank you. 🙏',
      ...media(REWARDS_IMAGE_URL),
    },
    BHIRAVA: {
      kind: 'BHIRAVA',
      title: 'Your Bhirava Pendent has been shipped',
      message:
        'After you receive it, please send us a photo of you wearing / holding the pendant. This helps us confirm delivery.\n\nThank you. 🙏',
      ...media(BHIRAVA_IMAGE_URL),
    },
  };

export const resolveShippedOrderKind = (input: {
  orderType?: string | null;
  orderNo?: string | null;
  product?: string | null;
  remarks?: string | null;
}): ShippedOrderKind => {
  const type = String(input.orderType || '').toUpperCase();
  const number = String(input.orderNo || '')
    .replace(/^#/, '')
    .toUpperCase();
  const product = String(input.product || '').toLowerCase();
  const remarks = String(input.remarks || '').toLowerCase();
  const hay = `${product} ${remarks}`;

  if (
    type === 'RAMAKOTI_BOOKS' ||
    type.includes('RAMAKOTI') ||
    number.startsWith('RK') ||
    hay.includes('ramakoti')
  ) {
    return 'RAMAKOTI';
  }
  if (
    type === 'SHIVAKOTI_BOOKS' ||
    type.includes('SHIVAKOTI') ||
    number.startsWith('SK') ||
    hay.includes('shivakoti') ||
    hay.includes('siva koti') ||
    hay.includes('sivakoti')
  ) {
    return 'SHIVAKOTI';
  }
  if (
    type === 'GOU_MAYA_BHASMA' ||
    type.includes('GOU_MAYA') ||
    number.startsWith('PB') ||
    number.startsWith('GM') ||
    hay.includes('gou maya') ||
    hay.includes('goumaya') ||
    hay.includes('pooja bhasmam') ||
    hay.includes('pooja bhasma')
  ) {
    return 'GOU_MAYA_BHASMA';
  }
  if (
    type === 'HOMA_BHASMA' ||
    number.startsWith('HB') ||
    (hay.includes('homa') && hay.includes('bhasma'))
  ) {
    return 'HOMA_BHASMA';
  }
  if (
    type === 'BIRAVA_PENDANT' ||
    type.includes('BIRAVA') ||
    type.includes('BHIRAVA') ||
    type.includes('PENDANT') ||
    number.startsWith('BP') ||
    hay.includes('birava') ||
    hay.includes('bhirava') ||
    hay.includes('pendant') ||
    hay.includes('pendent')
  ) {
    return 'BHIRAVA';
  }
  if (
    type === 'BANA_LINGAM' ||
    type.includes('BAANA') ||
    type.includes('BANA_LING') ||
    number.startsWith('BL') ||
    hay.includes('baanalingam') ||
    hay.includes('banalingam') ||
    hay.includes('lingam')
  ) {
    return 'BAANALINGAM';
  }
  return 'GENERIC';
};

export const getShippedNotifyContent = (input: {
  orderType?: string | null;
  orderNo?: string | null;
  product?: string | null;
  remarks?: string | null;
}): ShippedNotifyContent => {
  const kind = resolveShippedOrderKind(input);
  if (kind !== 'GENERIC') {
    return CONTENT[kind];
  }
  const product =
    String(input.product || 'your order').trim() || 'your order';
  return {
    kind: 'GENERIC',
    title: 'Your order has been shipped',
    message: `After you receive it, please send us a photo of you with the item (${product}). This helps us confirm safe delivery.\n\nThank you. 🙏`,
    ...media(REWARDS_IMAGE_URL),
  };
};

/** Append AWB / track lines to English body and every language pack message. */
export const appendShippedTracking = (
  content: ShippedNotifyContent,
  awb?: string | null,
  trackingUrl?: string | null,
): ShippedNotifyContent => {
  const tracking = String(awb || '').trim();
  const trackUrl = String(trackingUrl || '').trim();
  if (!tracking) {
    return content;
  }
  const suffix = `\n\nAWB: ${tracking}${
    trackUrl ? `\nTrack: ${trackUrl}` : ''
  }`;
  const nextTranslations: Record<string, ShippedNotifyLangFields> = {};
  const source = content.translations || {
    en: {title: content.title, message: content.message},
  };
  Object.entries(source).forEach(([code, fields]) => {
    nextTranslations[code] = {
      title: fields.title,
      message: `${fields.message}${suffix}`,
    };
  });
  return {
    ...content,
    message: `${content.message}${suffix}`,
    translations: nextTranslations,
  };
};
