import {AppIconName} from '../../components/icons/AppIcon';

export type SevaRequestKey =
  | 'HomaBhasma'
  | 'BiravaPendant'
  | 'ShivakotiBooks'
  | 'GouMayaBhasma'
  | 'Yantras'
  | 'TemplePrathistaYantras'
  | 'SevaHub';

export type SevaRequestKind =
  | 'HOMA_BHASMA'
  | 'BIRAVA_PENDANT'
  | 'SHIVAKOTI_BOOKS'
  | 'GOU_MAYA_BHASMA'
  | 'YANTRAS'
  | 'TEMPLE_PRATHISTA_YANTRA'
  | 'SEVA_HUB';

export type SevaRequestConfig = {
  kind: SevaRequestKind;
  formRoute: SevaRequestKey;
  reviewRoute:
    | 'HomaBhasmaReview'
    | 'BiravaPendantReview'
    | 'ShivakotiBooksReview'
    | 'GouMayaBhasmaReview'
    | 'YantrasReview'
    | 'TemplePrathistaYantrasReview'
    | 'SevaHubReview';
  icon: AppIconName;
  titleKey:
    | 'homaBhasma'
    | 'biravaPendant'
    | 'shivakotiBooks'
    | 'gouMayaBhasma'
    | 'yantras'
    | 'specifyYourYantra';
  detailKey:
    | 'homaBhasmaDesc'
    | 'biravaPendantSub'
    | 'shivakotiBooksIntro'
    | 'gouMayaBhasmaDesc'
    | 'yantrasDesc'
    | 'templePrathistaYantrasSub';
  pendingTitleKey:
    | 'homaBhasmaPendingOrderTitle'
    | 'biravaPendingOrderTitle'
    | 'shivakotiPendingOrderTitle'
    | 'gouMayaPendingOrderTitle'
    | 'yantrasPendingOrderTitle';
  pendingMessageKey:
    | 'homaBhasmaPendingOrderMessage'
    | 'biravaPendingOrderMessage'
    | 'shivakotiPendingOrderMessage'
    | 'gouMayaPendingOrderMessage'
    | 'yantrasPendingOrderMessage';
  registerNoteKey?:
    | 'shivakotiRegisterNote'
    | 'homaBhasmaRegisterNote'
    | 'gouMayaRegisterNote'
    | 'yantrasRegisterNote';
  matchOrder: (type: string, name: string, num: string) => boolean;
  showPhotos?: boolean;
  /** Local bundled video preview (tap opens full-screen player). */
  showVideo?: boolean;
};

const matchHoma = (type: string, name: string, num: string) => {
  if (
    type === 'GOU_MAYA_BHASMA' ||
    name.includes('gou maya') ||
    name.includes('goumaya') ||
    name.includes('pooja bhasmam') ||
    name.includes('pooja bhasma') ||
    num.startsWith('PB') ||
    num.startsWith('#PB') ||
    num.startsWith('GM') ||
    num.startsWith('#GM')
  ) {
    return false;
  }
  return (
    type === 'HOMA_BHASMA' ||
    (name.includes('homa') && name.includes('bhasma')) ||
    num.startsWith('HB') ||
    num.startsWith('#HB')
  );
};

const matchBirava = (type: string, name: string, num: string) =>
  type === 'BIRAVA_PENDANT' ||
  name.includes('birava') ||
  name.includes('bhirava') ||
  name.includes('pendant') ||
  name.includes('pendent') ||
  num.startsWith('BP') ||
  num.startsWith('#BP');

const matchShivakoti = (type: string, name: string, num: string) =>
  type === 'SHIVAKOTI_BOOKS' ||
  name.includes('shivakoti') ||
  name.includes('siva koti') ||
  name.includes('sivakoti') ||
  num.startsWith('SK') ||
  num.startsWith('#SK');

const matchGouMaya = (type: string, name: string, num: string) =>
  type === 'GOU_MAYA_BHASMA' ||
  name.includes('gou maya') ||
  name.includes('goumaya') ||
  name.includes('pooja bhasmam') ||
  name.includes('pooja bhasma') ||
  (name.includes('gou') && name.includes('bhasma')) ||
  num.startsWith('PB') ||
  num.startsWith('#PB') ||
  num.startsWith('GM') ||
  num.startsWith('#GM');

const matchYantras = (type: string, name: string, num: string) =>
  type === 'YANTRAS' ||
  name.includes('yantra') ||
  num.startsWith('YT') ||
  num.startsWith('#YT');

const matchSevaHub = (type: string, _name: string, num: string) =>
  type === 'SEVA_HUB' ||
  type.startsWith('Hub_') ||
  type.startsWith('HUB_') ||
  num.startsWith('SV') ||
  num.startsWith('#SV');

export const SEVA_REQUESTS: Record<SevaRequestKey, SevaRequestConfig> = {
  HomaBhasma: {
    kind: 'HOMA_BHASMA',
    formRoute: 'HomaBhasma',
    reviewRoute: 'HomaBhasmaReview',
    icon: 'homaBhasma',
    titleKey: 'homaBhasma',
    detailKey: 'homaBhasmaDesc',
    pendingTitleKey: 'homaBhasmaPendingOrderTitle',
    pendingMessageKey: 'homaBhasmaPendingOrderMessage',
    registerNoteKey: 'homaBhasmaRegisterNote',
    matchOrder: matchHoma,
  },
  BiravaPendant: {
    kind: 'BIRAVA_PENDANT',
    formRoute: 'BiravaPendant',
    reviewRoute: 'BiravaPendantReview',
    icon: 'biravaPendant',
    titleKey: 'biravaPendant',
    detailKey: 'biravaPendantSub',
    pendingTitleKey: 'biravaPendingOrderTitle',
    pendingMessageKey: 'biravaPendingOrderMessage',
    matchOrder: matchBirava,
    showPhotos: true,
  },
  ShivakotiBooks: {
    kind: 'SHIVAKOTI_BOOKS',
    formRoute: 'ShivakotiBooks',
    reviewRoute: 'ShivakotiBooksReview',
    icon: 'shivakoti',
    titleKey: 'shivakotiBooks',
    detailKey: 'shivakotiBooksIntro',
    pendingTitleKey: 'shivakotiPendingOrderTitle',
    pendingMessageKey: 'shivakotiPendingOrderMessage',
    registerNoteKey: 'shivakotiRegisterNote',
    matchOrder: matchShivakoti,
    showPhotos: true,
  },
  GouMayaBhasma: {
    kind: 'GOU_MAYA_BHASMA',
    formRoute: 'GouMayaBhasma',
    reviewRoute: 'GouMayaBhasmaReview',
    icon: 'gouMayaBhasma',
    titleKey: 'gouMayaBhasma',
    detailKey: 'gouMayaBhasmaDesc',
    pendingTitleKey: 'gouMayaPendingOrderTitle',
    pendingMessageKey: 'gouMayaPendingOrderMessage',
    registerNoteKey: 'gouMayaRegisterNote',
    matchOrder: matchGouMaya,
    showVideo: true,
  },
  Yantras: {
    kind: 'YANTRAS',
    formRoute: 'Yantras',
    reviewRoute: 'YantrasReview',
    icon: 'yantras',
    titleKey: 'yantras',
    detailKey: 'yantrasDesc',
    pendingTitleKey: 'yantrasPendingOrderTitle',
    pendingMessageKey: 'yantrasPendingOrderMessage',
    registerNoteKey: 'yantrasRegisterNote',
    matchOrder: matchYantras,
  },
  TemplePrathistaYantras: {
    kind: 'TEMPLE_PRATHISTA_YANTRA',
    formRoute: 'TemplePrathistaYantras',
    reviewRoute: 'TemplePrathistaYantrasReview',
    icon: 'templePrathistaYantra',
    titleKey: 'specifyYourYantra',
    detailKey: 'templePrathistaYantrasSub',
    pendingTitleKey: 'yantrasPendingOrderTitle',
    pendingMessageKey: 'yantrasPendingOrderMessage',
    registerNoteKey: 'yantrasRegisterNote',
    matchOrder: (type: string, _name: string, num: string) =>
      type === 'TEMPLE_PRATHISTA_YANTRA' || num.startsWith('TPY'),
  },
  SevaHub: {
    kind: 'SEVA_HUB',
    formRoute: 'SevaHub',
    reviewRoute: 'SevaHubReview',
    icon: 'yantras',
    titleKey: 'yantras',
    detailKey: 'yantrasDesc',
    pendingTitleKey: 'yantrasPendingOrderTitle',
    pendingMessageKey: 'yantrasPendingOrderMessage',
    registerNoteKey: 'yantrasRegisterNote',
    matchOrder: matchSevaHub,
  },
};

export const sevaRequestFromRoute = (name: string): SevaRequestConfig => {
  if (name.startsWith('Birava')) {
    return SEVA_REQUESTS.BiravaPendant;
  }
  if (name.startsWith('Shivakoti')) {
    return SEVA_REQUESTS.ShivakotiBooks;
  }
  if (name.startsWith('GouMaya')) {
    return SEVA_REQUESTS.GouMayaBhasma;
  }
  if (name.startsWith('TemplePrathistaYantra')) {
    return SEVA_REQUESTS.TemplePrathistaYantras;
  }
  if (name.startsWith('Yantra')) {
    return SEVA_REQUESTS.Yantras;
  }
  if (name.startsWith('SevaHub')) {
    return SEVA_REQUESTS.SevaHub;
  }
  return SEVA_REQUESTS.HomaBhasma;
};
