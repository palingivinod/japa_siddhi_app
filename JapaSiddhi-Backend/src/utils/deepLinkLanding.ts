/**
 * HTTPS open-app pages on Render: japasiddhi://… with the phone's store as fallback.
 * Copy is localized (en/hi/te/kn/ta/ml/mr/bn/or). Pass ?lang=te to force.
 * Store links are chosen on the server from User-Agent. Helmet CSP blocks the
 * inline scripts, so iPhone must not depend on JavaScript to leave Play Store.
 */

import {
  getLandingPack,
  LANDING_LANG_LABELS,
  LANDING_LANGS,
  LandingLang,
  landingLangFromAccept,
  resolveLandingLang,
} from './deepLinkLandingI18n';

export const PLAYSTORE =
  'https://play.google.com/store/apps/details?id=com.japasiddhi';

// Set IOS_APP_STORE_URL to override the live listing.
export const APPSTORE =
  String(process.env.IOS_APP_STORE_URL || '').trim() ||
  'https://apps.apple.com/app/id6830778361';

export const isAndroidUserAgent = (userAgent?: string | null) =>
  /Android/i.test(String(userAgent || ''));

export const isIosUserAgent = (userAgent?: string | null) =>
  /iPhone|iPad|iPod/i.test(String(userAgent || ''));

const escapeHtml = (value: string) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const toAndroidIntentUrl = (deepLink: string) => {
  const raw = String(deepLink || '').trim();
  const withoutScheme = raw.replace(/^japasiddhi:\/\//i, '');
  if (!withoutScheme || withoutScheme === raw) {
    return raw;
  }
  const fallback = encodeURIComponent(PLAYSTORE);
  return `intent://${withoutScheme}#Intent;scheme=japasiddhi;package=com.japasiddhi;S.browser_fallback_url=${fallback};end`;
};

export const pickLandingLang = (input: {
  queryLang?: string | null;
  acceptLanguage?: string | null;
}): LandingLang => {
  const fromQuery = String(input.queryLang || '').trim();
  if (fromQuery) {
    return resolveLandingLang(fromQuery);
  }
  return landingLangFromAccept(input.acceptLanguage);
};

const storeChoiceForUserAgent = (userAgent?: string | null) => {
  if (isIosUserAgent(userAgent)) {
    return {
      href: APPSTORE,
      labelFromPlay: (label: string) => label.replace(/Play Store/g, 'App Store'),
    };
  }
  if (isAndroidUserAgent(userAgent)) {
    return {
      href: PLAYSTORE,
      labelFromPlay: (label: string) => label,
    };
  }
  return {
    href: '/get-app',
    labelFromPlay: (label: string) =>
      label.replace(/\s*\((?:Play Store|App Store)\)\s*/g, '').trim() || label,
  };
};

export const renderStoreChooser = (): string => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Download Japa Siddhi</title>
  <style>
    body {
      margin: 0; padding: 24px 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #FFFDF9; color: #3A2010;
      display: flex; justify-content: center; align-items: center; min-height: 90vh;
    }
    .card {
      background: #FFFFFF; border-radius: 20px; padding: 32px 24px;
      max-width: 440px; width: 100%; text-align: center;
      border: 1.5px solid #F3E6D0;
    }
    h1 { font-size: 22px; color: #2D5016; margin: 0 0 10px; }
    p { font-size: 14px; color: #665242; line-height: 1.6; margin: 0 0 24px; }
    a {
      display: block; font-weight: 800; padding: 14px 20px; border-radius: 12px;
      text-decoration: none; font-size: 16px; margin-bottom: 12px;
    }
    .ios { background: #111111; color: #FFFFFF; }
    .android { background: #2D5016; color: #FFFFFF; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Download Japa Siddhi</h1>
    <p>Choose the store for this phone.</p>
    <a class="ios" href="${escapeHtml(APPSTORE)}">Download on the App Store</a>
    <a class="android" href="${escapeHtml(PLAYSTORE)}">Get it on Google Play</a>
  </div>
</body>
</html>
`.trim();

export const renderDeepLinkLanding = (input: {
  title: string;
  subtitle: string;
  appDeepLink: string;
  icon?: string;
  lang?: LandingLang | string | null;
  userAgent?: string | null;
}): string => {
  const lang = resolveLandingLang(input.lang);
  const pack = getLandingPack(lang);
  const title = escapeHtml(input.title);
  const subtitle = escapeHtml(input.subtitle);
  const deepLink = escapeHtml(input.appDeepLink);
  const intentUrl = toAndroidIntentUrl(input.appDeepLink);
  const icon = escapeHtml(input.icon || '🪔');
  const openInApp = escapeHtml(pack.ui.openInApp);
  const store = storeChoiceForUserAgent(input.userAgent);
  const downloadLabel = escapeHtml(store.labelFromPlay(pack.ui.downloadPlay));
  const storeHref = escapeHtml(store.href);
  const openHref = escapeHtml(
    isAndroidUserAgent(input.userAgent) ? intentUrl : input.appDeepLink,
  );
  const notOpening = escapeHtml(pack.ui.notOpening);
  const langLabel = escapeHtml(pack.ui.langLabel);

  const langOptions = LANDING_LANGS.map(
    code =>
      `<option value="${code}"${code === lang ? ' selected' : ''}>${escapeHtml(
        LANDING_LANG_LABELS[code],
      )}</option>`,
  ).join('');

  return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} - Japa Siddhi</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 24px 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", sans-serif;
      background: #FFFDF9; color: #3A2010;
      display: flex; justify-content: center; align-items: center; min-height: 90vh;
    }
    .card {
      background: #FFFFFF; border-radius: 20px; padding: 32px 24px;
      max-width: 440px; width: 100%; text-align: center;
      border: 1.5px solid #F3E6D0; box-shadow: 0 10px 30px rgba(86,53,15,0.09);
      position: relative;
    }
    .lang-row {
      display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      margin: -8px 0 16px; font-size: 12px; color: #8A6A4A;
    }
    .lang-row select {
      border: 1px solid #E8D9B8; border-radius: 8px; padding: 6px 8px;
      background: #FFFDF9; color: #3A2010; font-size: 13px;
    }
    .icon { font-size: 52px; margin-bottom: 14px; }
    h1 { font-size: 22px; color: #2D5016; margin: 0 0 10px; font-weight: 800; }
    p { font-size: 14px; color: #665242; line-height: 1.6; margin: 0 0 24px; }
    .hint { font-size: 13px; color: #8A6A4A; margin: 0 0 18px; display: none; }
    .hint.show { display: block; }
    .btn-app {
      display: block; background: #DDA15E; color: #2C1810; font-weight: 800;
      padding: 15px 20px; border-radius: 12px; text-decoration: none; font-size: 16px;
      box-shadow: 0 4px 14px rgba(221,161,94,0.35); margin-bottom: 12px;
    }
    .btn-play {
      display: block; background: #2D5016; color: #FFFFFF; font-weight: 700;
      padding: 13px 20px; border-radius: 12px; text-decoration: none; font-size: 14px;
    }
  </style>
  <script>
    (function () {
      var deepLink = ${JSON.stringify(input.appDeepLink)};
      var intentUrl = ${JSON.stringify(intentUrl)};
      var isAndroid = /Android/i.test(navigator.userAgent || '');
      var isIOS =
        /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      // Chrome/Brave often ignore custom japasiddhi:// taps; Intent URLs open the app.
      var target = isAndroid ? intentUrl : deepLink;
      window.__openAppDeepLink = function (e) {
        try {
          if (e && e.preventDefault) { e.preventDefault(); }
          window.location.href = target;
        } catch (err) {
          window.location.href = deepLink;
        }
        return false;
      };
      // iOS Safari shows "address is invalid" if the installed build lacks the scheme.
      if (!isIOS) {
        setTimeout(function () {
          window.location.href = target;
        }, 150);
      }
      window.__isIOSLanding = isIOS;
      setTimeout(function () {
        var hint = document.getElementById('dl-hint');
        if (hint) { hint.className = 'hint show'; }
      }, 1600);
      window.__setLandingLang = function (code) {
        try {
          var url = new URL(window.location.href);
          url.searchParams.set('lang', code);
          window.location.href = url.toString();
        } catch (e) {}
      };
    })();
  </script>
</head>
<body>
  <div class="card">
    <div class="lang-row">
      <label for="dl-lang">${langLabel}</label>
      <select id="dl-lang" onchange="window.__setLandingLang(this.value)">
        ${langOptions}
      </select>
    </div>
    <div class="icon">${icon}</div>
    <h1>${title}</h1>
    <p>${subtitle}</p>
    <p id="dl-hint" class="hint show">${notOpening}</p>
    <a id="dl-app" href="${openHref}" class="btn-app" onclick="return window.__openAppDeepLink(event);">${openInApp}</a>
    <a id="dl-store" href="${storeHref}" class="btn-play">${downloadLabel}</a>
  </div>
  <script>
    (function () {
      if (!window.__isIOSLanding) { return; }
      var appBtn = document.getElementById('dl-app');
      if (appBtn) { appBtn.setAttribute('href', ${JSON.stringify(input.appDeepLink)}); }
      var storeBtn = document.getElementById('dl-store');
      if (storeBtn) {
        storeBtn.setAttribute('href', ${JSON.stringify(APPSTORE)});
        storeBtn.textContent = storeBtn.textContent.replace('Play Store', 'App Store');
      }
    })();
  </script>
</body>
</html>
  `.trim();
};

type MsBase = {deepLink: string; amount?: number; kind: 'amount' | 'custom' | 'autopay' | 'default'};

const MS_META: Record<string, MsBase> = {
  '58': {kind: 'amount', amount: 58, deepLink: 'japasiddhi://ms/58'},
  '116': {kind: 'amount', amount: 116, deepLink: 'japasiddhi://ms/116'},
  '200': {kind: 'amount', amount: 200, deepLink: 'japasiddhi://ms/200'},
  '216': {kind: 'amount', amount: 216, deepLink: 'japasiddhi://ms/216'},
  custom: {kind: 'custom', deepLink: 'japasiddhi://ms/custom'},
  custo: {kind: 'custom', deepLink: 'japasiddhi://ms/custom'},
  autopay: {kind: 'autopay', deepLink: 'japasiddhi://ms/autopay'},
};

export const resolveMonthlySupportLanding = (
  slug: string,
  lang?: string | null,
) => {
  const pack = getLandingPack(lang);
  const key = String(slug || '')
    .trim()
    .toLowerCase();
  const meta = key ? MS_META[key] : undefined;
  if (meta?.kind === 'amount' && meta.amount) {
    const copy = pack.ms.amount(meta.amount);
    return {...copy, deepLink: meta.deepLink};
  }
  if (meta?.kind === 'custom') {
    return {...pack.ms.custom, deepLink: meta.deepLink};
  }
  if (meta?.kind === 'autopay') {
    return {...pack.ms.autopay, deepLink: meta.deepLink};
  }
  return {...pack.ms.default, deepLink: 'japasiddhi://monthly-support'};
};

type BookMeta = {
  key:
    | 'nithyaHomam'
    | 'banaLingam'
    | 'annaSantharpana'
    | 'japaAnnadanam'
    | 'monthlySupport'
    | 'ramakoti'
    | 'homaBhasma'
    | 'birava'
    | 'seva'
    | 'festivals';
  deepLink: string;
  icon?: string;
};

const BOOK_META: Record<string, BookMeta> = {
  'nithya-homam': {
    key: 'nithyaHomam',
    deepLink: 'japasiddhi://book/nithya-homam',
    icon: '🔥',
  },
  'nitya-homam': {
    key: 'nithyaHomam',
    deepLink: 'japasiddhi://book/nithya-homam',
    icon: '🔥',
  },
  homam: {
    key: 'nithyaHomam',
    deepLink: 'japasiddhi://book/nithya-homam',
    icon: '🔥',
  },
  'bana-lingam': {key: 'banaLingam', deepLink: 'japasiddhi://book/bana-lingam'},
  banalingam: {key: 'banaLingam', deepLink: 'japasiddhi://book/bana-lingam'},
  baanalingam: {key: 'banaLingam', deepLink: 'japasiddhi://book/bana-lingam'},
  annadanam: {
    key: 'annaSantharpana',
    deepLink: 'japasiddhi://book/annadanam',
    icon: '🍲',
  },
  annasantharpana: {
    key: 'annaSantharpana',
    deepLink: 'japasiddhi://annasantharpana',
    icon: '🍲',
  },
  'japa-annadanam': {
    key: 'japaAnnadanam',
    deepLink: 'japasiddhi://book/japa-annadanam',
    icon: '🍲',
  },
  donate: {
    key: 'monthlySupport',
    deepLink: 'japasiddhi://monthly-support',
  },
  ramakoti: {key: 'ramakoti', deepLink: 'japasiddhi://book/ramakoti'},
  'homa-bhasma': {key: 'homaBhasma', deepLink: 'japasiddhi://book/homa-bhasma'},
  bhasma: {key: 'homaBhasma', deepLink: 'japasiddhi://book/homa-bhasma'},
  birava: {key: 'birava', deepLink: 'japasiddhi://book/birava'},
  'birava-pendant': {key: 'birava', deepLink: 'japasiddhi://book/birava'},
  seva: {key: 'seva', deepLink: 'japasiddhi://book/seva'},
  festivals: {key: 'festivals', deepLink: 'japasiddhi://book/festivals'},
};

export const resolveBookingLanding = (
  slug: string,
  lang?: string | null,
) => {
  const pack = getLandingPack(lang);
  const key = String(slug || '')
    .trim()
    .toLowerCase();
  const meta = key ? BOOK_META[key] : undefined;
  if (meta) {
    const copy = pack.book[meta.key];
    return {...copy, deepLink: meta.deepLink, icon: meta.icon};
  }
  return {
    ...pack.book.seva,
    deepLink: 'japasiddhi://book/seva',
    icon: '🪔',
  };
};
