const IS_PRODUCTION = !__DEV__;

// Debug (Metro / USB): local backend via adb reverse.
// Release (Play Store / GitHub Actions APK-IPA): Render production API.
const DEV_API_URL = 'http://127.0.0.1:5000/api/v1';
const PROD_API_URL = 'https://japasiddhi.onrender.com/api/v1';

// Debug builds talk to Render too, so USB testing and the Play Store app share
// one database. Set this to false to go back to the laptop backend.
const USE_PRODUCTION_API_IN_DEV = true;

const ENV = {
  APP_NAME: 'Japa Siddhi',

  VERSION: '1.3.1',

  IS_PRODUCTION,

  // Release APK from GitHub Actions uses PROD_API_URL automatically (__DEV__=false).
  API_URL:
    IS_PRODUCTION || USE_PRODUCTION_API_IN_DEV ? PROD_API_URL : DEV_API_URL,

  TIMEOUT: 120000,

  GOOGLE_MAP_KEY: '',

  // Firebase Console → Project settings → Your apps → Web client ID
  // (client_type 3 / "Web client"). Required for Continue with Google.
  GOOGLE_WEB_CLIENT_ID:
    '89483752433-qm61dvgo3um3jit5l9lokdqj8vg2g9h5.apps.googleusercontent.com',

  // Firebase iOS OAuth client (client_type 2). Required for Google sign-in on iPhone.
  GOOGLE_IOS_CLIENT_ID:
    '89483752433-5mo8tneko4634toohk7m23qigvifldgk.apps.googleusercontent.com',

  // Meta Developer Console → Your App → Settings → Basic
  // Also paste the same App ID / Client Token into:
  //   android/app/src/main/res/values/strings.xml
  //   ios/JapaSiddhi/Info.plist (FacebookAppID / FacebookClientToken)
  // Enable Facebook as a sign-in provider in Firebase Authentication.
  FACEBOOK_APP_ID: '3042346889453119',
  FACEBOOK_CLIENT_TOKEN: 'be339eb4f3fc489ac6a0e1be11c686f2',

  RAZORPAY_KEY: '',

  APPLE_PAY_KEY: '',

  PLAYSTORE_URL: 'https://play.google.com/store/apps/details?id=com.japasiddhi',

  APPSTORE_URL: 'https://apps.apple.com/app/id6830778361',

  SUPPORT_EMAIL: 'bilvapatratrust@gmail.com',

  SUPPORT_PHONE: '',

  WEBSITE: 'https://japasiddhi.com',

  PRIVACY_POLICY_URL:
    'https://cdn.jsdelivr.net/gh/sriurjith/JapaSiddhi@main/docs/privacy.html',

  DEFAULT_LANGUAGE: 'en',

  DEFAULT_COUNTRY: 'IN',
};

export default ENV;
