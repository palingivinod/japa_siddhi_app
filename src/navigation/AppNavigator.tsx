import React from 'react';
import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {navigationRef} from './navigationRef';
import {withAuth} from '../modules/common/AuthGate';
import {withAdminAuth} from '../modules/admin/AdminAuthGate';

import SplashScreen from '../modules/auth/SplashScreen';
import LanguageSelectScreen from '../modules/auth/LanguageSelectScreen';
import LoginScreen from '../modules/auth/LoginScreen';
import LoginCredentialScreen from '../modules/auth/LoginCredentialScreen';
import CreateAccountScreen from '../modules/auth/CreateAccountScreen';
import ForgotPasswordScreen from '../modules/auth/ForgotPasswordScreen';
import OtpScreen from '../modules/auth/OtpScreen';
import SocialAuthScreen from '../modules/auth/SocialAuthScreen';
import SignupPersonalScreen from '../modules/auth/SignupPersonalScreen';
import SignupSpiritualScreen from '../modules/auth/SignupSpiritualScreen';
import SignupPhotoScreen from '../modules/auth/SignupPhotoScreen';
import RegistrationCompleteScreen from '../modules/auth/RegistrationCompleteScreen';
import CompleteProfileScreen from '../modules/auth/CompleteProfileScreen';
import HomeScreen from '../modules/home/screens/HomeScreen';
import IntroVideosScreen from '../modules/home/screens/IntroVideosScreen';
import BannerDetailScreen from '../modules/home/screens/BannerDetailScreen';
import ActivityDetailScreen from '../modules/home/screens/ActivityDetailScreen';
import OtherActivitiesScreen from '../modules/home/screens/OtherActivitiesScreen';
import TopChantersScreen from '../modules/home/screens/TopChantersScreen';
import IntroVideoPlayerScreen from '../modules/home/screens/IntroVideoPlayerScreen';
import JapaHubScreen from '../modules/japa/JapaHubScreen';
import CommunityJapaScreen from '../modules/japa/CommunityJapaScreen';
import MantraSelectScreen from '../modules/japa/MantraSelectScreen';
import GoalSelectScreen from '../modules/japa/GoalSelectScreen';
import ReferenceChantScreen from '../modules/japa/ReferenceChantScreen';
import JapaPausedScreen from '../modules/japa/JapaPausedScreen';
import JapaProgressScreen from '../modules/japa/JapaProgressScreen';
import JapaGoalCompleteScreen from '../modules/japa/JapaGoalCompleteScreen';
import PrivateJapaScreen from '../modules/japa/PrivateJapaScreen';
import YourJapasScreen from '../modules/japa/YourJapasScreen';
import SevaHubScreen from '../modules/seva/SevaHubScreen';
import ChantScreen from '../modules/chant/ChantScreen';
import ChallengesScreen from '../modules/challenges/ChallengesScreen';
import ChallengeDetailsScreen from '../modules/challenges/ChallengeDetailsScreen';
import ChallengeProgressScreen from '../modules/challenges/ChallengeProgressScreen';
import ChallengeLeaderboardScreen from '../modules/challenges/ChallengeLeaderboardScreen';
import ChallengeMyRankScreen from '../modules/challenges/ChallengeMyRankScreen';
import ChallengeRewardSelectScreen from '../modules/challenges/ChallengeRewardSelectScreen';
import ChallengeRewardConfirmScreen from '../modules/challenges/ChallengeRewardConfirmScreen';
import ChallengeRewardClaimedScreen from '../modules/challenges/ChallengeRewardClaimedScreen';
import ChallengeRewardDeliveryScreen from '../modules/challenges/ChallengeRewardDeliveryScreen';
import ChallengeRewardOrderCreatedScreen from '../modules/challenges/ChallengeRewardOrderCreatedScreen';
import ChallengeRulesScreen from '../modules/challenges/ChallengeRulesScreen';
import RewardTermsScreen from '../modules/challenges/RewardTermsScreen';
import ChallengeCompleteScreen from '../modules/challenges/ChallengeCompleteScreen';
import FamilyJapaScreen from '../modules/family/FamilyJapaScreen';
import DonateScreen from '../modules/donate/DonateScreen';
import JapaAnnadanamScreen from '../modules/donate/JapaAnnadanamScreen';
import MilestoneNotificationsScreen from '../modules/donate/MilestoneNotificationsScreen';
import MilestoneRewardSelectScreen from '../modules/donate/MilestoneRewardSelectScreen';
import MilestoneRewardAddressScreen from '../modules/donate/MilestoneRewardAddressScreen';
import MilestoneRewardOverviewScreen from '../modules/donate/MilestoneRewardOverviewScreen';
import MarakataShivlingClaimScreen from '../modules/profile/MarakataShivlingClaimScreen';
import RelativeRewardClaimScreen from '../modules/profile/RelativeRewardClaimScreen';
import GeneralAnnadanamScreen from '../modules/donate/GeneralAnnadanamScreen';
import DonationFormScreen from '../modules/donate/DonationFormScreen';
import MonthlySupportScreen from '../modules/home/screens/MonthlySupportScreen';
import MonthlySupportThankYouScreen from '../modules/home/screens/MonthlySupportThankYouScreen';
import TempleReclaimScreen from '../modules/templeReclaim/TempleReclaimScreen';
import AutopayRequestScreen from '../modules/home/screens/AutopayRequestScreen';
import FestivalsScreen from '../modules/festivals/FestivalsScreen';
import ProgressScreen from '../modules/progress/ProgressScreen';
import AnalyticsHubScreen from '../modules/analytics/AnalyticsHubScreen';
import JapaOverviewScreen from '../modules/analytics/JapaOverviewScreen';
import DailyAnalyticsScreen from '../modules/analytics/DailyAnalyticsScreen';
import WeeklyAnalyticsScreen from '../modules/analytics/WeeklyAnalyticsScreen';
import MonthlyAnalyticsScreen from '../modules/analytics/MonthlyAnalyticsScreen';
import LifetimeAnalyticsScreen from '../modules/analytics/LifetimeAnalyticsScreen';
import GoalAnalyticsScreen from '../modules/analytics/GoalAnalyticsScreen';
import StreakAnalyticsScreen from '../modules/analytics/StreakAnalyticsScreen';
import ProfileViewScreen from '../modules/profile/ProfileViewScreen';
import GalleryScreen from '../modules/gallery/GalleryScreen';
import GalleryCategoryScreen from '../modules/gallery/GalleryCategoryScreen';
import GalleryPostScreen from '../modules/gallery/GalleryPostScreen';
import PersonalDetailsScreen from '../modules/profile/PersonalDetailsScreen';
import AddAddressScreen from '../modules/profile/AddAddressScreen';
import SpiritualDetailsScreen from '../modules/profile/SpiritualDetailsScreen';
import SettingsScreen from '../modules/profile/SettingsScreen';
import SharedNotificationScreen from '../modules/notifications/SharedNotificationScreen';
import CalendarScreen from '../modules/calendar/CalendarScreen';
import CalendarDayScreen from '../modules/calendar/CalendarDayScreen';
import CalendarTaskScreen from '../modules/calendar/CalendarTaskScreen';
import AboutAppScreen from '../modules/profile/AboutAppScreen';
import AvailableRewardsScreen from '../modules/profile/AvailableRewardsScreen';
import TransactionHistoryScreen from '../modules/profile/TransactionHistoryScreen';
import BanaLingamScreen from '../modules/banaLingam/BanaLingamScreen';
import NithyaHomamScreen from '../modules/homam/NithyaHomamScreen';
import HomamUpdatesScreen from '../modules/homam/HomamUpdatesScreen';
import AnnaUpdatesScreen from '../modules/donate/AnnaUpdatesScreen';
import HomamEnrollScreen from '../modules/homam/HomamEnrollScreen';
import HomamConfirmationScreen from '../modules/homam/HomamConfirmationScreen';
import CheckoutScreen from '../modules/payments/CheckoutScreen';
import PaymentConfirmationScreen from '../modules/payments/PaymentConfirmationScreen';
import PaymentReceiptViewScreen from '../modules/payments/PaymentReceiptViewScreen';
import OrdersScreen from '../modules/orders/OrdersScreen';
import OrderDetailsScreen from '../modules/orders/OrderDetailsScreen';
import OrderTrackingScreen from '../modules/orders/OrderTrackingScreen';
import DeliveryStatusScreen from '../modules/orders/DeliveryStatusScreen';
import CustomerCareScreen from '../modules/customerCare/CustomerCareScreen';
import RaiseTicketScreen from '../modules/customerCare/RaiseTicketScreen';
import MyTicketsScreen from '../modules/customerCare/MyTicketsScreen';
import WhatsAppSupportScreen from '../modules/customerCare/WhatsAppSupportScreen';
import CallSupportScreen from '../modules/customerCare/CallSupportScreen';
import FaqScreen from '../modules/customerCare/FaqScreen';
import NotificationsScreen from '../modules/notifications/NotificationsScreen';
import FeedbackScreen from '../modules/feedback/FeedbackScreen';
import FeedbackConfirmationScreen from '../modules/feedback/FeedbackConfirmationScreen';
import PrivacyPolicyScreen from '../modules/legal/PrivacyPolicyScreen';
import DesignSystemScreen from '../modules/screens/DesignSystemScreen';
import ScreenIndexScreen from '../modules/screens/ScreenIndexScreen';
import BanaLingamReviewScreen from '../modules/banaLingam/BanaLingamReviewScreen';
import RamakotiBooksScreen from '../modules/ramakoti/RamakotiBooksScreen';
import RamakotiBooksReviewScreen from '../modules/ramakoti/RamakotiBooksReviewScreen';
import SevaRequestScreen from '../modules/sevaRequest/SevaRequestScreen';
import SevaRequestReviewScreen from '../modules/sevaRequest/SevaRequestReviewScreen';
import DonationConfirmationScreen from '../modules/donate/DonationConfirmationScreen';
import WelcomeGiftScreen from '../modules/auth/WelcomeGiftScreen';
import AdminHubScreen from '../modules/admin/AdminHubScreen';
import AdminLoginScreen from '../modules/admin/AdminLoginScreen';
import AdminForgotPasswordScreen from '../modules/admin/AdminForgotPasswordScreen';
import AdminDashboardScreen from '../modules/admin/AdminDashboardScreen';
import AdminAccountsScreen from '../modules/admin/AdminAccountsScreen';
import AdminUsersScreen from '../modules/admin/AdminUsersScreen';
import AdminUserLookupScreen from '../modules/admin/AdminUserLookupScreen';
import AdminUserDetailsScreen from '../modules/admin/AdminUserDetailsScreen';
import AdminUserEditScreen from '../modules/admin/AdminUserEditScreen';
import AdminJapaScreen from '../modules/admin/AdminJapaScreen';
import AdminMantrasScreen from '../modules/admin/AdminMantrasScreen';
import AdminMantraCategoryScreen from '../modules/admin/AdminMantraCategoryScreen';
import AdminMantraEditScreen from '../modules/admin/AdminMantraEditScreen';
import AdminChallengeCreateScreen from '../modules/admin/AdminChallengeCreateScreen';
import AdminChallengesScreen from '../modules/admin/AdminChallengesScreen';
import AdminRewardsScreen from '../modules/admin/AdminRewardsScreen';
import AdminRewardStockScreen from '../modules/admin/AdminRewardStockScreen';
import AdminNotificationsScreen from '../modules/admin/AdminNotificationsScreen';
import AdminNotificationAnalyticsScreen from '../modules/admin/AdminNotificationAnalyticsScreen';
import AdminOrdersScreen from '../modules/admin/AdminOrdersScreen';
import AdminCancelledOrdersScreen from '../modules/admin/AdminCancelledOrdersScreen';
import AdminOrderHistoryScreen from '../modules/admin/AdminOrderHistoryScreen';
import AdminOrderBlockedUsersScreen from '../modules/admin/AdminOrderBlockedUsersScreen';
import AdminOutOfDtdcOrdersScreen from '../modules/admin/AdminOutOfDtdcOrdersScreen';
import AdminDeliveryPlatformsScreen from '../modules/admin/AdminDeliveryPlatformsScreen';
import AdminOrderDetailsScreen from '../modules/admin/AdminOrderDetailsScreen';
import AdminProductsScreen from '../modules/admin/AdminProductsScreen';
import AdminYantrasScreen from '../modules/admin/AdminYantrasScreen';
import AdminYantraEditScreen from '../modules/admin/AdminYantraEditScreen';
import AdminSevaCategoryEditScreen from '../modules/admin/AdminSevaCategoryEditScreen';
import AdminSevaCategoryItemsScreen from '../modules/admin/AdminSevaCategoryItemsScreen';
import AdminSevaCategoryItemEditScreen from '../modules/admin/AdminSevaCategoryItemEditScreen';
import YantrasCatalogScreen from '../modules/seva/YantrasCatalogScreen';
import SevaHubCatalogScreen from '../modules/seva/SevaHubCatalogScreen';
import AdminBannersScreen from '../modules/admin/AdminBannersScreen';
import AdminBannerAnalyticsScreen from '../modules/admin/AdminBannerAnalyticsScreen';
import AdminHomamAnalyticsScreen from '../modules/admin/AdminHomamAnalyticsScreen';
import AdminAnnaAnalyticsScreen from '../modules/admin/AdminAnnaAnalyticsScreen';
import AdminActivitiesScreen from '../modules/admin/AdminActivitiesScreen';
import AdminNotificationTemplatesScreen from '../modules/admin/AdminNotificationTemplatesScreen';
import AdminActivityAnalyticsScreen from '../modules/admin/AdminActivityAnalyticsScreen';
import AdminTop10ListScreen from '../modules/admin/AdminTop10ListScreen';
import AdminTodosScreen from '../modules/admin/AdminTodosScreen';
import AdminPaymentsScreen from '../modules/admin/AdminPaymentsScreen';
import AdminPaymentDetailScreen from '../modules/admin/AdminPaymentDetailScreen';
import AdminAnnadanamScreen from '../modules/admin/AdminAnnadanamScreen';
import AdminBaanalingamScreen from '../modules/admin/AdminBaanalingamScreen';
import AdminNithyaHomamScreen from '../modules/admin/AdminNithyaHomamScreen';
import AdminMeetingScreen from '../modules/admin/AdminMeetingScreen';
import AdminSupportScreen from '../modules/admin/AdminSupportScreen';
import AdminFeedbackScreen from '../modules/admin/AdminFeedbackScreen';
import AdminFeedbackDetailsScreen from '../modules/admin/AdminFeedbackDetailsScreen';
import AdminAnalyticsDashboardScreen from '../modules/admin/AdminAnalyticsDashboardScreen';
import AdminUserDemographicsScreen from '../modules/admin/AdminUserDemographicsScreen';
import AdminJapaAnalyticsScreen from '../modules/admin/AdminJapaAnalyticsScreen';
import AdminSamuhikaAnalyticsScreen from '../modules/admin/AdminSamuhikaAnalyticsScreen';
import AdminChallengeAnalyticsScreen from '../modules/admin/AdminChallengeAnalyticsScreen';
import AdminDonationAnalyticsScreen from '../modules/admin/AdminDonationAnalyticsScreen';
import AdminFestivalAnalyticsScreen from '../modules/admin/AdminFestivalAnalyticsScreen';
import AdminLanguagesScreen from '../modules/admin/AdminLanguagesScreen';
import AdminMultilingualContentScreen from '../modules/admin/AdminMultilingualContentScreen';
import AdminExportReportsScreen from '../modules/admin/AdminExportReportsScreen';
import AdminDobDetailsScreen from '../modules/admin/AdminDobDetailsScreen';
import AdminRegionAnalyticsScreen from '../modules/admin/AdminRegionAnalyticsScreen';
import AdminAutopayRequestsScreen from '../modules/admin/AdminAutopayRequestsScreen';
import AdminSevaScreen from '../modules/admin/AdminSevaScreen';
import AdminSevaDetailListScreen from '../modules/admin/AdminSevaDetailListScreen';
import AdminHomamMasterListScreen from '../modules/admin/AdminHomamMasterListScreen';
import AdminOutOfAppScreen from '../modules/admin/AdminOutOfAppScreen';
import AdminTempleReclaimScreen from '../modules/admin/AdminTempleReclaimScreen';
import AdminTemplePrathistaYantraScreen from '../modules/admin/AdminTemplePrathistaYantraScreen';
import AdminMoreScreen from '../modules/admin/AdminMoreScreen';
import AdminGalleryScreen from '../modules/admin/AdminGalleryScreen';
import AdminGalleryCategoryScreen from '../modules/admin/AdminGalleryCategoryScreen';

export type RootStackParamList = {
  Splash: undefined;
  LanguageSelect: {fromSettings?: boolean} | undefined;
  Login: {forceLoginForm?: boolean} | undefined;
  LoginCredential: {channel: 'email' | 'phone'};
  CreateAccount: undefined;
  ForgotPassword: {identifier?: string; email?: string} | undefined;
  SocialAuth: {provider?: string} | undefined;
  OtpScreen: {
    phoneNumber: string;
    confirmation?: unknown;
    mobileCountryCode?: string;
    mobileNumber?: string;
    email?: string;
    sentTo?: string;
    password?: string;
    mode?: 'register';
  };
  SignupPersonal: any;
  SignupSpiritual: any;
  SignupPhoto: any;
  RegistrationComplete: undefined;
  WelcomeGift: undefined;
  CompleteProfile: {
    phoneNumber?: string;
    email?: string;
    mobileCountryCode?: string;
    mobileNumber?: string;
  };
  Home: undefined;
  JapaHub: undefined;
  CommunityJapa:
    | {
        categoryCode?: string;
        mantraId?: number;
      }
    | undefined;
  MantraSelect: {mode?: string; mantraId?: number; mantraName?: string} | undefined;
  GoalSelect: {mode?: string; mantraId?: number; goal?: number; challengeId?: number; privateMantra?: string} | undefined;
  ReferenceChant: {
    mode?: string;
    mantraId?: number;
    goal?: number;
    challengeId?: number;
    initialCount?: number;
    privateMantra?: string;
    challengeMantra?: string;
  } | undefined;
  JapaPaused: {count?: number; goal?: number} | undefined;
  JapaProgress:
    | {
        count?: number;
        goal?: number;
        dailyTarget?: number;
        todayCount?: number;
        sessionCount?: number;
        completed?: boolean;
        japaGoalId?: number;
        mantraName?: string;
      }
    | undefined;
  JapaGoalComplete:
    | {
        count?: number;
        goal?: number;
        mode?: string;
        mantraId?: number;
        privateMantra?: string;
        japaGoalId?: number;
        userTotal?: number;
      }
    | undefined;
  PrivateJapa: undefined;
  YourJapas: undefined;
  SevaHub: undefined;
  Chant: {
    mode?: 'community' | 'private';
    mantraId?: number;
    goal?: number;
    challengeId?: number;
    privateMantra?: string;
    personalMantraId?: number;
    japaGoalId?: number;
    durationMs?: number;
    resume?: boolean;
    initialCount?: number;
    /** Already-posted watermark for resume — avoids 0 flash before draft load. */
    postedCount?: number;
    /** Today's saved count for this goal — lets Chant unlock without waiting on APIs. */
    todayCompletedCount?: number;
    dailyTarget?: number;
    challengeMantra?: string;
    fromHome?: boolean;
    recentOnly?: boolean;
  } | undefined;
  Challenges: undefined;
  ChallengeDetails: {id?: number} | undefined;
  ChallengeRules: undefined;
  RewardTerms: undefined;
  ChallengeProgress: {id?: number} | undefined;
  ChallengeLeaderboard: {id?: number} | undefined;
  ChallengeMyRank:
    | {
        id?: number;
        rank?: number;
        currentValue?: number;
        totalPlayers?: number;
      }
    | undefined;
  ChallengeRewardSelect: {id?: number} | undefined;
  ChallengeRewardConfirm:
    | {id?: number; rewardId?: number; rewardName?: string}
    | undefined;
  ChallengeRewardClaimed:
    | {id?: number; rewardId?: number; rewardName?: string}
    | undefined;
  ChallengeRewardDelivery:
    | {id?: number; rewardName?: string}
    | undefined;
  ChallengeRewardOrderCreated:
    | {
        id?: number;
        rewardName?: string;
        orderId?: number;
        orderNumber?: string;
      }
    | undefined;
  ChallengeComplete:
    | {
        id?: number;
        count?: number;
        goal?: number;
        mode?: string;
        mantraId?: number;
        privateMantra?: string;
      }
    | undefined;
  FamilyJapa: undefined;
  Donate: undefined;
  MonthlySupport:
    | {
        amount?: number;
        openCustom?: boolean;
        openAutopay?: boolean;
      }
    | undefined;
  AutopayRequest: undefined;
  JapaAnnadanam:
    | {persons?: number; suggestPersons?: boolean}
    | undefined;
  MilestoneNotifications: undefined;
  SharedNotification: {slug: string} | undefined;
  MilestoneRewardSelect: {target?: number} | undefined;
  MilestoneRewardAddress:
    | {target?: number; rewardId?: number; rewardName?: string}
    | undefined;
  MilestoneRewardOverview:
    | {
        target?: number;
        rewardId?: number;
        rewardName?: string;
        fullName?: string;
        mobile?: string;
        address?: string;
        city?: string;
        state?: string;
        pinCode?: string;
        claimKind?: string;
      }
    | undefined;
  MarakataShivlingClaim:
    | {rewardId?: number | string; rewardName?: string}
    | undefined;
  RelativeRewardClaim:
    | {
        rewardId?: number | string;
        rewardName?: string;
        extraJapas?: number;
        unlockTarget?: number;
      }
    | undefined;
  GeneralAnnadanam: undefined;
  DonationForm: any;
  DonationPayment: any;
  Festivals: undefined;
  IntroVideos: undefined;
  BannerDetail: {bannerId: number | string};
  ActivityDetail: {activityKey: 'annasantharpana' | 'homam'};
  OtherActivities: {feed?: 'other' | 'homam'} | undefined;
  TopChanters: {source?: 'home' | 'notification'} | undefined;
  IntroVideoPlayer:
    | {videoId?: string; fromAuth?: boolean}
    | undefined;
  Progress: undefined;
  AnalyticsHub: undefined;
  JapaOverview: undefined;
  DailyAnalytics: undefined;
  WeeklyAnalytics: undefined;
  MonthlyAnalytics: undefined;
  LifetimeAnalytics: undefined;
  GoalAnalytics: undefined;
  StreakAnalytics: undefined;
  Profile: undefined;
  Gallery: undefined;
  GalleryCategory: {categoryId: string; title?: string};
  GalleryPost: {postId: string};
  PersonalDetails: {profile?: any} | undefined;
  AddAddress:
    | {returnTo?: string; editAddress?: string; selectedAddress?: string}
    | undefined;
  SpiritualDetails: {profile?: any} | undefined;
  Settings: undefined;
  Calendar: {date?: string} | undefined;
  CalendarDay: {date: string};
  CalendarTask: {date: string; clientId?: string; time?: string};
  AboutApp: undefined;
  AvailableRewards: undefined;
  Rewards: undefined;
  BanaLingam: undefined;
  BanaLingamPayment: any;
  PaymentConfirmation: any;
  MonthlySupportThankYou: any;
  TempleReclaim: undefined;
  PaymentReceiptView: any;
  NithyaHomam: undefined;
  HomamUpdates: {source?: 'services' | 'notification'} | undefined;
  AnnaUpdates: {source?: 'services' | 'notification'} | undefined;
  HomamEnroll: undefined;
  HomamPayment: any;
  HomamConfirmation: any;
  Orders: undefined;
  TransactionHistory: undefined;
  OrderDetails: {id?: number; order?: any} | undefined;
  OrderTracking: {id?: number; order?: any} | undefined;
  DeliveryStatus: {id?: number; order?: any} | undefined;
  CustomerCare: undefined;
  RaiseTicket: undefined;
  MyTickets: undefined;
  WhatsAppSupport: undefined;
  CallSupport: undefined;
  Faq: undefined;
  Notifications: undefined;
  Feedback: undefined;
  FeedbackConfirmation: undefined;
  PrivacyPolicy: undefined;
  DesignSystem: undefined;
  ScreenIndex: undefined;
  BanaLingamReview: any;
  RamakotiBooks: undefined;
  RamakotiBooksReview: any;
  HomaBhasma: undefined;
  HomaBhasmaReview: any;
  TemplePrathistaYantras: undefined;
  TemplePrathistaYantrasReview: any;
  BiravaPendant: undefined;
  BiravaPendantReview: any;
  ShivakotiBooks: undefined;
  ShivakotiBooksReview: any;
  GouMayaBhasma: undefined;
  GouMayaBhasmaReview: any;
  Yantras: undefined;
  YantrasForm:
    | {
        yantraId?: string;
        yantraTitle?: string;
        yantraDescription?: string;
        yantraImageUrl?: string;
        selectedAddress?: string;
      }
    | undefined;
  YantrasReview: any;
  SevaHubCatalog:
    | {
        categoryId?: string;
        categoryKey?: string;
        categoryName?: string;
      }
    | undefined;
  SevaHubForm:
    | {
        sevaCategoryId?: string;
        sevaCategoryKey?: string;
        sevaCategoryName?: string;
        sevaProductId?: string;
        sevaProductTitle?: string;
        sevaProductDescription?: string;
        sevaProductImageUrl?: string;
        selectedAddress?: string;
      }
    | undefined;
  SevaHubReview: any;
  DonationConfirmation: any;
  AdminHub: undefined;
  AdminLogin: undefined;
  AdminForgotPassword: {email?: string} | undefined;
  AdminDashboard: undefined;
  AdminAccounts: undefined;
  AdminUsers: undefined;
  AdminUserLookup: undefined;
  AdminUserDetails: {userId?: string} | undefined;
  AdminUserEdit: {userId?: string} | undefined;
  AdminJapa: undefined;
  AdminMantras: {list?: 'SAMUHIKA' | 'ANTHARANGA' | 'BOTH'} | undefined;
  AdminMantraCategory:
    | {
        list?: 'SAMUHIKA' | 'ANTHARANGA' | 'BOTH';
        categoryCode?: string;
        categoryName?: string;
      }
    | undefined;
  AdminMantraEdit:
    | {
        mantraId?: string;
        japaList?: string;
        categoryCode?: string;
        categoryName?: string;
      }
    | undefined;
  AdminChallengeCreate:
    | {
        id?: string;
        title?: string;
        description?: string;
        detail?: string;
        targetValue?: number;
        rewardName?: string;
        rewardIds?: string[];
        startDate?: string;
        endDate?: string;
        mantra?: string;
        translations?: string;
      }
    | undefined;
  AdminChallenges: undefined;
  AdminRewards: undefined;
  AdminRewardStock:
    | {
        id: string;
        name?: string;
        stock?: number;
      }
    | undefined;
  AdminNotifications:
    | {
        selectedUsers?: Array<{
          id: string;
          name: string;
          userCode?: string;
          mobile?: string;
          email?: string;
        }>;
      }
    | undefined;
  AdminNotificationAnalytics: undefined;
  AdminOrders: undefined;
  AdminCancelledOrders: undefined;
  AdminOrderHistory: undefined;
  AdminOrderBlockedUsers: undefined;
  AdminOutOfDtdcOrders: undefined;
  AdminDeliveryPlatforms: undefined;
  AdminAutopayRequests: undefined;
  AdminSeva: undefined;
  AdminSevaDetailList:
    | {
        type?: 'ANNADANAM' | 'NITHYA_HOMAM';
        title?: string;
      }
    | undefined;
  AdminHomamMasterList: undefined;
  AdminOutOfApp:
    | {
        type?: 'HOMAM' | 'ANNADANAM' | 'TEMPLE_RECLAIM';
        title?: string;
      }
    | undefined;
  AdminTempleReclaim:
    | {
        mode?: 'ADD' | 'HISTORY';
        title?: string;
      }
    | undefined;
  AdminTemplePrathistaYantra: undefined;
  AdminMeeting: undefined;
  AdminOrderDetails: {orderId?: string} | undefined;
  AdminProducts: undefined;
  AdminYantras: undefined;
  AdminYantraEdit:
    | {
        id?: string;
        title?: string;
        description?: string;
        imageUrl?: string;
        inStock?: boolean;
      }
    | undefined;
  AdminSevaCategoryEdit:
    | {
        id?: string;
        key?: string;
        name?: string;
        description?: string;
        imageUrl?: string;
        inStock?: boolean;
        translations?: Record<string, {title?: string; description?: string}>;
      }
    | undefined;
  AdminSevaCategoryItems:
    | {categoryId?: string; categoryName?: string}
    | undefined;
  AdminSevaCategoryItemEdit:
    | {
        categoryId?: string;
        categoryName?: string;
        id?: string;
        title?: string;
        description?: string;
        imageUrl?: string;
        inStock?: boolean;
        translations?: Record<string, {title?: string; description?: string}>;
      }
    | undefined;
  AdminBanners: undefined;
  AdminBannerAnalytics: undefined;
  AdminHomamAnalytics: undefined;
  AdminAnnaAnalytics: undefined;
  AdminActivities: undefined;
  AdminNotificationTemplates: undefined;
  AdminActivityAnalytics: undefined;
  AdminTop10List: undefined;
  AdminTodos: undefined;
  AdminPayments: undefined;
  AdminPaymentDetail:
    | {
        period?: 'today' | 'week' | 'month';
      }
    | undefined;
  AdminAnnadanam: undefined;
  AdminBaanalingam: undefined;
  AdminNithyaHomam: undefined;
  AdminSupport: undefined;
  AdminFeedback: undefined;
  AdminFeedbackDetails:
    | {
        feedbackId?: string;
        userId?: string;
        name?: string;
        userCode?: string;
        mobileNumber?: string;
        japaCount?: number;
        rating?: string;
        comment?: string;
        videoUrl?: string | null;
      }
    | undefined;
  AdminAnalyticsDashboard: undefined;
  AdminUserDemographics: undefined;
  AdminJapaAnalytics: undefined;
  AdminSamuhikaAnalytics: undefined;
  AdminChallengeAnalytics: undefined;
  AdminDonationAnalytics: undefined;
  AdminFestivalAnalytics: undefined;
  AdminLanguages: undefined;
  AdminMultilingualContent: undefined;
  AdminExportReports: undefined;
  AdminDobDetails: undefined;
  AdminRegionAnalytics: undefined;
  AdminMore: undefined;
  AdminGallery: undefined;
  AdminGalleryCategory: {categoryId: string; title?: string};
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const ProtectedHome = withAuth(HomeScreen);
const ProtectedIntroVideos = withAuth(IntroVideosScreen);
const ProtectedBannerDetail = withAuth(BannerDetailScreen);
const ProtectedActivityDetail = withAuth(ActivityDetailScreen);
const ProtectedOtherActivities = withAuth(OtherActivitiesScreen);
const ProtectedTopChanters = withAuth(TopChantersScreen);
const ProtectedIntroVideoPlayer = withAuth(IntroVideoPlayerScreen);
const ProtectedJapaHub = withAuth(JapaHubScreen);
const ProtectedCommunity = withAuth(CommunityJapaScreen);
const ProtectedMantra = withAuth(MantraSelectScreen);
const ProtectedGoal = withAuth(GoalSelectScreen);
const ProtectedReference = withAuth(ReferenceChantScreen);
const ProtectedPaused = withAuth(JapaPausedScreen);
const ProtectedJapaProgress = withAuth(JapaProgressScreen);
const ProtectedJapaGoalComplete = withAuth(JapaGoalCompleteScreen);
const ProtectedPrivate = withAuth(PrivateJapaScreen);
const ProtectedYourJapas = withAuth(YourJapasScreen);
const ProtectedSevaHub = withAuth(SevaHubScreen);
const ProtectedChant = withAuth(ChantScreen);
const ProtectedChallenges = withAuth(ChallengesScreen);
const ProtectedChallengeDetails = withAuth(ChallengeDetailsScreen);
const ProtectedChallengeRules = withAuth(ChallengeRulesScreen);
const ProtectedRewardTerms = withAuth(RewardTermsScreen);
const ProtectedChallengeProgress = withAuth(ChallengeProgressScreen);
const ProtectedChallengeLeaderboard = withAuth(ChallengeLeaderboardScreen);
const ProtectedChallengeMyRank = withAuth(ChallengeMyRankScreen);
const ProtectedChallengeRewardSelect = withAuth(ChallengeRewardSelectScreen);
const ProtectedChallengeRewardConfirm = withAuth(ChallengeRewardConfirmScreen);
const ProtectedChallengeRewardClaimed = withAuth(ChallengeRewardClaimedScreen);
const ProtectedChallengeRewardDelivery = withAuth(ChallengeRewardDeliveryScreen);
const ProtectedChallengeRewardOrderCreated = withAuth(
  ChallengeRewardOrderCreatedScreen,
);
const ProtectedChallengeComplete = withAuth(ChallengeCompleteScreen);
const ProtectedFamily = withAuth(FamilyJapaScreen);
const ProtectedDonate = withAuth(DonateScreen);
const ProtectedJapaAnnadanam = withAuth(JapaAnnadanamScreen);
const ProtectedMilestoneNotes = withAuth(MilestoneNotificationsScreen);
const ProtectedMilestoneRewardSelect = withAuth(MilestoneRewardSelectScreen);
const ProtectedMilestoneRewardAddress = withAuth(MilestoneRewardAddressScreen);
const ProtectedMilestoneRewardOverview = withAuth(MilestoneRewardOverviewScreen);
const ProtectedMarakataShivlingClaim = withAuth(MarakataShivlingClaimScreen);
const ProtectedRelativeRewardClaim = withAuth(RelativeRewardClaimScreen);
const ProtectedGeneralAnnadanam = withAuth(GeneralAnnadanamScreen);
const ProtectedDonationForm = withAuth(DonationFormScreen);
const ProtectedMonthlySupport = withAuth(MonthlySupportScreen);
const ProtectedMonthlySupportThankYou = withAuth(MonthlySupportThankYouScreen);
const ProtectedTempleReclaim = withAuth(TempleReclaimScreen);
const ProtectedAutopayRequest = withAuth(AutopayRequestScreen);
const ProtectedCheckout = withAuth(CheckoutScreen);
const ProtectedPaymentConfirmation = withAuth(PaymentConfirmationScreen);
const ProtectedPaymentReceiptView = withAuth(PaymentReceiptViewScreen);
const ProtectedFestivals = withAuth(FestivalsScreen);
const ProtectedProgress = withAuth(ProgressScreen);
const ProtectedAnalyticsHub = withAuth(AnalyticsHubScreen);
const ProtectedJapaOverview = withAuth(JapaOverviewScreen);
const ProtectedDailyAnalytics = withAuth(DailyAnalyticsScreen);
const ProtectedWeeklyAnalytics = withAuth(WeeklyAnalyticsScreen);
const ProtectedMonthlyAnalytics = withAuth(MonthlyAnalyticsScreen);
const ProtectedLifetimeAnalytics = withAuth(LifetimeAnalyticsScreen);
const ProtectedGoalAnalytics = withAuth(GoalAnalyticsScreen);
const ProtectedStreakAnalytics = withAuth(StreakAnalyticsScreen);
const ProtectedProfile = withAuth(ProfileViewScreen);
const ProtectedGallery = withAuth(GalleryScreen);
const ProtectedGalleryCategory = withAuth(GalleryCategoryScreen);
const ProtectedGalleryPost = withAuth(GalleryPostScreen);
const ProtectedPersonal = withAuth(PersonalDetailsScreen);
const ProtectedAddAddress = withAuth(AddAddressScreen);
const ProtectedSpiritual = withAuth(SpiritualDetailsScreen);
const ProtectedSettings = withAuth(SettingsScreen);
const ProtectedSharedNotification = withAuth(SharedNotificationScreen);
const ProtectedCalendar = withAuth(CalendarScreen);
const ProtectedCalendarDay = withAuth(CalendarDayScreen);
const ProtectedCalendarTask = withAuth(CalendarTaskScreen);
const ProtectedAboutApp = withAuth(AboutAppScreen);
const ProtectedAvailableRewards = withAuth(AvailableRewardsScreen);
const ProtectedBanaLingam = withAuth(BanaLingamScreen);
const ProtectedHomam = withAuth(NithyaHomamScreen);
const ProtectedHomamUpdates = withAuth(HomamUpdatesScreen);
const ProtectedAnnaUpdates = withAuth(AnnaUpdatesScreen);
const ProtectedHomamEnroll = withAuth(HomamEnrollScreen);
const ProtectedHomamConfirmation = withAuth(HomamConfirmationScreen);
const ProtectedOrders = withAuth(OrdersScreen);
const ProtectedTransactionHistory = withAuth(TransactionHistoryScreen);
const ProtectedOrderDetails = withAuth(OrderDetailsScreen);
const ProtectedOrderTracking = withAuth(OrderTrackingScreen);
const ProtectedDeliveryStatus = withAuth(DeliveryStatusScreen);
const ProtectedCare = withAuth(CustomerCareScreen);
const ProtectedRaiseTicket = withAuth(RaiseTicketScreen);
const ProtectedMyTickets = withAuth(MyTicketsScreen);
const ProtectedWhatsApp = withAuth(WhatsAppSupportScreen);
const ProtectedCallSupport = withAuth(CallSupportScreen);
const ProtectedFaq = withAuth(FaqScreen);
const ProtectedNotifications = withAuth(NotificationsScreen);
const ProtectedFeedback = withAuth(FeedbackScreen);
const ProtectedFeedbackConfirmation = withAuth(FeedbackConfirmationScreen);
const ProtectedDesignSystem = withAuth(DesignSystemScreen);
const ProtectedScreenIndex = withAuth(ScreenIndexScreen);
const ProtectedBanaReview = withAuth(BanaLingamReviewScreen);
const ProtectedRamakoti = withAuth(RamakotiBooksScreen);
const ProtectedRamakotiReview = withAuth(RamakotiBooksReviewScreen);
const ProtectedSevaRequest = withAuth(SevaRequestScreen);
const ProtectedSevaRequestReview = withAuth(SevaRequestReviewScreen);
const ProtectedDonationConfirmation = withAuth(DonationConfirmationScreen);
const ProtectedWelcomeGift = withAuth(WelcomeGiftScreen);
const ProtectedAdminHub = AdminHubScreen;
const ProtectedAdminLogin = AdminLoginScreen;
const ProtectedAdminForgotPassword = AdminForgotPasswordScreen;
const ProtectedAdminDashboard = withAdminAuth(AdminDashboardScreen);
const ProtectedAdminAccounts = withAdminAuth(AdminAccountsScreen);
const ProtectedAdminUsers = withAdminAuth(AdminUsersScreen);
const ProtectedAdminUserLookup = withAdminAuth(AdminUserLookupScreen);
const ProtectedAdminUserDetails = withAdminAuth(AdminUserDetailsScreen);
const ProtectedAdminUserEdit = withAdminAuth(AdminUserEditScreen);
const ProtectedAdminJapa = withAdminAuth(AdminJapaScreen);
const ProtectedAdminMantras = withAdminAuth(AdminMantrasScreen);
const ProtectedAdminMantraCategory = withAdminAuth(AdminMantraCategoryScreen);
const ProtectedAdminMantraEdit = withAdminAuth(AdminMantraEditScreen);
const ProtectedAdminChallengeCreate = withAdminAuth(AdminChallengeCreateScreen);
const ProtectedAdminChallenges = withAdminAuth(AdminChallengesScreen);
const ProtectedAdminRewards = withAdminAuth(AdminRewardsScreen);
const ProtectedAdminRewardStock = withAdminAuth(AdminRewardStockScreen);
const ProtectedAdminNotifications = withAdminAuth(AdminNotificationsScreen);
const ProtectedAdminNotificationAnalytics = withAdminAuth(AdminNotificationAnalyticsScreen);
const ProtectedAdminOrders = withAdminAuth(AdminOrdersScreen);
const ProtectedAdminCancelledOrders = withAdminAuth(AdminCancelledOrdersScreen);
const ProtectedAdminOrderHistory = withAdminAuth(AdminOrderHistoryScreen);
const ProtectedAdminOrderBlockedUsers = withAdminAuth(
  AdminOrderBlockedUsersScreen,
);
const ProtectedAdminOutOfDtdcOrders = withAdminAuth(
  AdminOutOfDtdcOrdersScreen,
);
const ProtectedAdminDeliveryPlatforms = withAdminAuth(
  AdminDeliveryPlatformsScreen,
);
const ProtectedAdminAutopayRequests = withAdminAuth(AdminAutopayRequestsScreen);
const ProtectedAdminSeva = withAdminAuth(AdminSevaScreen);
const ProtectedAdminSevaDetailList = withAdminAuth(AdminSevaDetailListScreen);
const ProtectedAdminHomamMasterList = withAdminAuth(AdminHomamMasterListScreen);
const ProtectedAdminOutOfApp = withAdminAuth(AdminOutOfAppScreen);
const ProtectedAdminTempleReclaim = withAdminAuth(AdminTempleReclaimScreen);
const ProtectedAdminTemplePrathistaYantra = withAdminAuth(
  AdminTemplePrathistaYantraScreen,
);
const ProtectedAdminMeeting = withAdminAuth(AdminMeetingScreen);
const ProtectedAdminOrderDetails = withAdminAuth(AdminOrderDetailsScreen);
const ProtectedAdminProducts = withAdminAuth(AdminProductsScreen);
const ProtectedAdminYantras = withAdminAuth(AdminYantrasScreen);
const ProtectedAdminYantraEdit = withAdminAuth(AdminYantraEditScreen);
const ProtectedAdminSevaCategoryEdit = withAdminAuth(AdminSevaCategoryEditScreen);
const ProtectedAdminSevaCategoryItems = withAdminAuth(
  AdminSevaCategoryItemsScreen,
);
const ProtectedAdminSevaCategoryItemEdit = withAdminAuth(
  AdminSevaCategoryItemEditScreen,
);
const ProtectedYantrasCatalog = withAuth(YantrasCatalogScreen);
const ProtectedSevaHubCatalog = withAuth(SevaHubCatalogScreen);
const ProtectedAdminBanners = withAdminAuth(AdminBannersScreen);
const ProtectedAdminBannerAnalytics = withAdminAuth(AdminBannerAnalyticsScreen);
const ProtectedAdminHomamAnalytics = withAdminAuth(AdminHomamAnalyticsScreen);
const ProtectedAdminAnnaAnalytics = withAdminAuth(AdminAnnaAnalyticsScreen);
const ProtectedAdminActivities = withAdminAuth(AdminActivitiesScreen);
const ProtectedAdminNotificationTemplates = withAdminAuth(
  AdminNotificationTemplatesScreen,
);
const ProtectedAdminActivityAnalytics = withAdminAuth(
  AdminActivityAnalyticsScreen,
);
const ProtectedAdminTop10List = withAdminAuth(AdminTop10ListScreen);
const ProtectedAdminTodos = withAdminAuth(AdminTodosScreen);
const ProtectedAdminPayments = withAdminAuth(AdminPaymentsScreen);
const ProtectedAdminPaymentDetail = withAdminAuth(AdminPaymentDetailScreen);
const ProtectedAdminAnnadanam = withAdminAuth(AdminAnnadanamScreen);
const ProtectedAdminBaanalingam = withAdminAuth(AdminBaanalingamScreen);
const ProtectedAdminNithyaHomam = withAdminAuth(AdminNithyaHomamScreen);
const ProtectedAdminSupport = withAdminAuth(AdminSupportScreen);
const ProtectedAdminFeedback = withAdminAuth(AdminFeedbackScreen);
const ProtectedAdminFeedbackDetails = withAdminAuth(AdminFeedbackDetailsScreen);
const ProtectedAdminAnalyticsDashboard = withAdminAuth(AdminAnalyticsDashboardScreen);
const ProtectedAdminUserDemographics = withAdminAuth(AdminUserDemographicsScreen);
const ProtectedAdminJapaAnalytics = withAdminAuth(AdminJapaAnalyticsScreen);
const ProtectedAdminSamuhikaAnalytics = withAdminAuth(
  AdminSamuhikaAnalyticsScreen,
);
const ProtectedAdminChallengeAnalytics = withAdminAuth(
  AdminChallengeAnalyticsScreen,
);
const ProtectedAdminDonationAnalytics = withAdminAuth(AdminDonationAnalyticsScreen);
const ProtectedAdminFestivalAnalytics = withAdminAuth(AdminFestivalAnalyticsScreen);
const ProtectedAdminLanguages = withAdminAuth(AdminLanguagesScreen);
const ProtectedAdminMultilingualContent = withAdminAuth(
  AdminMultilingualContentScreen,
);
const ProtectedAdminExportReports = withAdminAuth(AdminExportReportsScreen);
const ProtectedAdminDobDetails = withAdminAuth(AdminDobDetailsScreen);
const ProtectedAdminRegionAnalytics = withAdminAuth(AdminRegionAnalyticsScreen);
const ProtectedAdminMore = withAdminAuth(AdminMoreScreen);
const ProtectedAdminGallery = withAdminAuth(AdminGalleryScreen);
const ProtectedAdminGalleryCategory = withAdminAuth(AdminGalleryCategoryScreen);

const AppNavigator = () => {
  return (
    <NavigationContainer
      ref={navigationRef}
      theme={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: '#F9E7CF',
          card: '#F9E7CF',
        },
      }}>
      <Stack.Navigator
        initialRouteName="Splash"
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: {backgroundColor: '#F9E7CF'},
        }}>
        {__DEV__ ? (
          <>
            <Stack.Screen
              name="DesignSystem"
              component={ProtectedDesignSystem}
            />
            <Stack.Screen
              name="ScreenIndex"
              component={ProtectedScreenIndex}
            />
          </>
        ) : null}
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="LanguageSelect" component={LanguageSelectScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen
          name="LoginCredential"
          component={LoginCredentialScreen}
        />
        <Stack.Screen name="CreateAccount" component={CreateAccountScreen} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
        <Stack.Screen name="SocialAuth" component={SocialAuthScreen} />
        <Stack.Screen name="OtpScreen" component={OtpScreen} />
        <Stack.Screen name="SignupPersonal" component={SignupPersonalScreen} />
        <Stack.Screen name="SignupSpiritual" component={SignupSpiritualScreen} />
        <Stack.Screen name="SignupPhoto" component={SignupPhotoScreen} />
        <Stack.Screen
          name="RegistrationComplete"
          component={RegistrationCompleteScreen}
        />
        <Stack.Screen name="WelcomeGift" component={ProtectedWelcomeGift} />
        <Stack.Screen
          name="CompleteProfile"
          component={CompleteProfileScreen}
        />
        <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
        <Stack.Screen name="Home" component={ProtectedHome} />
        <Stack.Screen name="IntroVideos" component={ProtectedIntroVideos} />
        <Stack.Screen name="BannerDetail" component={ProtectedBannerDetail} />
        <Stack.Screen
          name="ActivityDetail"
          component={ProtectedActivityDetail}
        />
        <Stack.Screen
          name="OtherActivities"
          component={ProtectedOtherActivities}
        />
        <Stack.Screen name="TopChanters" component={ProtectedTopChanters} />
        <Stack.Screen
          name="IntroVideoPlayer"
          component={ProtectedIntroVideoPlayer}
        />
        <Stack.Screen name="JapaHub" component={ProtectedJapaHub} />
        <Stack.Screen name="CommunityJapa" component={ProtectedCommunity} />
        <Stack.Screen name="MantraSelect" component={ProtectedMantra} />
        <Stack.Screen name="GoalSelect" component={ProtectedGoal} />
        <Stack.Screen name="ReferenceChant" component={ProtectedReference} />
        <Stack.Screen name="JapaPaused" component={ProtectedPaused} />
        <Stack.Screen name="JapaProgress" component={ProtectedJapaProgress} />
        <Stack.Screen
          name="JapaGoalComplete"
          component={ProtectedJapaGoalComplete}
        />
        <Stack.Screen name="PrivateJapa" component={ProtectedPrivate} />
        <Stack.Screen name="YourJapas" component={ProtectedYourJapas} />
        <Stack.Screen name="SevaHub" component={ProtectedSevaHub} />
        <Stack.Screen name="Chant" component={ProtectedChant} />
        <Stack.Screen name="Challenges" component={ProtectedChallenges} />
        <Stack.Screen
          name="ChallengeDetails"
          component={ProtectedChallengeDetails}
        />
        <Stack.Screen
          name="ChallengeRules"
          component={ProtectedChallengeRules}
        />
        <Stack.Screen name="RewardTerms" component={ProtectedRewardTerms} />
        <Stack.Screen
          name="ChallengeProgress"
          component={ProtectedChallengeProgress}
        />
        <Stack.Screen
          name="ChallengeLeaderboard"
          component={ProtectedChallengeLeaderboard}
        />
        <Stack.Screen
          name="ChallengeMyRank"
          component={ProtectedChallengeMyRank}
        />
        <Stack.Screen
          name="ChallengeRewardSelect"
          component={ProtectedChallengeRewardSelect}
        />
        <Stack.Screen
          name="ChallengeRewardConfirm"
          component={ProtectedChallengeRewardConfirm}
        />
        <Stack.Screen
          name="ChallengeRewardClaimed"
          component={ProtectedChallengeRewardClaimed}
        />
        <Stack.Screen
          name="ChallengeRewardDelivery"
          component={ProtectedChallengeRewardDelivery}
        />
        <Stack.Screen
          name="ChallengeRewardOrderCreated"
          component={ProtectedChallengeRewardOrderCreated}
        />
        <Stack.Screen
          name="ChallengeComplete"
          component={ProtectedChallengeComplete}
        />
        <Stack.Screen name="FamilyJapa" component={ProtectedFamily} />
        <Stack.Screen name="Donate" component={ProtectedDonate} />
        <Stack.Screen name="MonthlySupport" component={ProtectedMonthlySupport} />
        <Stack.Screen name="TempleReclaim" component={ProtectedTempleReclaim} />
        <Stack.Screen name="AutopayRequest" component={ProtectedAutopayRequest} />
        <Stack.Screen
          name="MonthlySupportThankYou"
          component={ProtectedMonthlySupportThankYou}
        />
        <Stack.Screen name="JapaAnnadanam" component={ProtectedJapaAnnadanam} />
        <Stack.Screen
          name="MilestoneNotifications"
          component={ProtectedMilestoneNotes}
        />
        <Stack.Screen
          name="MilestoneRewardSelect"
          component={ProtectedMilestoneRewardSelect}
        />
        <Stack.Screen
          name="MilestoneRewardAddress"
          component={ProtectedMilestoneRewardAddress}
        />
        <Stack.Screen
          name="MilestoneRewardOverview"
          component={ProtectedMilestoneRewardOverview}
        />
        <Stack.Screen
          name="MarakataShivlingClaim"
          component={ProtectedMarakataShivlingClaim}
        />
        <Stack.Screen
          name="RelativeRewardClaim"
          component={ProtectedRelativeRewardClaim}
        />
        <Stack.Screen
          name="GeneralAnnadanam"
          component={ProtectedGeneralAnnadanam}
        />
        <Stack.Screen name="DonationForm" component={ProtectedDonationForm} />
        <Stack.Screen name="DonationPayment" component={ProtectedCheckout} />
        <Stack.Screen
          name="DonationConfirmation"
          component={ProtectedDonationConfirmation}
        />
        <Stack.Screen name="Festivals" component={ProtectedFestivals} />
        <Stack.Screen name="Progress" component={ProtectedProgress} />
        <Stack.Screen name="AnalyticsHub" component={ProtectedAnalyticsHub} />
        <Stack.Screen name="JapaOverview" component={ProtectedJapaOverview} />
        <Stack.Screen name="DailyAnalytics" component={ProtectedDailyAnalytics} />
        <Stack.Screen
          name="WeeklyAnalytics"
          component={ProtectedWeeklyAnalytics}
        />
        <Stack.Screen
          name="MonthlyAnalytics"
          component={ProtectedMonthlyAnalytics}
        />
        <Stack.Screen
          name="LifetimeAnalytics"
          component={ProtectedLifetimeAnalytics}
        />
        <Stack.Screen name="GoalAnalytics" component={ProtectedGoalAnalytics} />
        <Stack.Screen
          name="StreakAnalytics"
          component={ProtectedStreakAnalytics}
        />
        <Stack.Screen name="Profile" component={ProtectedProfile} />
        <Stack.Screen name="Gallery" component={ProtectedGallery} />
        <Stack.Screen
          name="GalleryCategory"
          component={ProtectedGalleryCategory}
        />
        <Stack.Screen name="GalleryPost" component={ProtectedGalleryPost} />
        <Stack.Screen name="PersonalDetails" component={ProtectedPersonal} />
        <Stack.Screen name="AddAddress" component={ProtectedAddAddress} />
        <Stack.Screen name="SpiritualDetails" component={ProtectedSpiritual} />
        <Stack.Screen name="Settings" component={ProtectedSettings} />
        <Stack.Screen
          name="SharedNotification"
          component={ProtectedSharedNotification}
        />
        <Stack.Screen name="Calendar" component={ProtectedCalendar} />
        <Stack.Screen name="CalendarDay" component={ProtectedCalendarDay} />
        <Stack.Screen name="CalendarTask" component={ProtectedCalendarTask} />
        <Stack.Screen name="AboutApp" component={ProtectedAboutApp} />
        <Stack.Screen
          name="AvailableRewards"
          component={ProtectedAvailableRewards}
        />
        <Stack.Screen
          name="Rewards"
          component={ProtectedAvailableRewards}
        />
        <Stack.Screen name="BanaLingam" component={ProtectedBanaLingam} />
        <Stack.Screen name="BanaLingamReview" component={ProtectedBanaReview} />
        <Stack.Screen name="RamakotiBooks" component={ProtectedRamakoti} />
        <Stack.Screen name="RamakotiBooksReview" component={ProtectedRamakotiReview} />
        <Stack.Screen name="HomaBhasma" component={ProtectedSevaRequest} />
        <Stack.Screen name="HomaBhasmaReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen
          name="TemplePrathistaYantras"
          component={ProtectedSevaRequest}
        />
        <Stack.Screen
          name="TemplePrathistaYantrasReview"
          component={ProtectedSevaRequestReview}
        />
        <Stack.Screen name="BiravaPendant" component={ProtectedSevaRequest} />
        <Stack.Screen name="BiravaPendantReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen name="ShivakotiBooks" component={ProtectedSevaRequest} />
        <Stack.Screen name="ShivakotiBooksReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen name="GouMayaBhasma" component={ProtectedSevaRequest} />
        <Stack.Screen name="GouMayaBhasmaReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen name="Yantras" component={ProtectedYantrasCatalog} />
        <Stack.Screen name="YantrasForm" component={ProtectedSevaRequest} />
        <Stack.Screen name="YantrasReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen name="SevaHubCatalog" component={ProtectedSevaHubCatalog} />
        <Stack.Screen name="SevaHubForm" component={ProtectedSevaRequest} />
        <Stack.Screen name="SevaHubReview" component={ProtectedSevaRequestReview} />
        <Stack.Screen name="BanaLingamPayment" component={ProtectedCheckout} />
        <Stack.Screen
          name="PaymentConfirmation"
          component={ProtectedPaymentConfirmation}
        />
        <Stack.Screen
          name="PaymentReceiptView"
          component={ProtectedPaymentReceiptView}
        />
        <Stack.Screen name="NithyaHomam" component={ProtectedHomam} />
        <Stack.Screen name="HomamUpdates" component={ProtectedHomamUpdates} />
        <Stack.Screen name="AnnaUpdates" component={ProtectedAnnaUpdates} />
        <Stack.Screen name="HomamEnroll" component={ProtectedHomamEnroll} />
        <Stack.Screen name="HomamPayment" component={ProtectedCheckout} />
        <Stack.Screen
          name="HomamConfirmation"
          component={ProtectedHomamConfirmation}
        />
        <Stack.Screen name="Orders" component={ProtectedOrders} />
        <Stack.Screen
          name="TransactionHistory"
          component={ProtectedTransactionHistory}
        />
        <Stack.Screen name="OrderDetails" component={ProtectedOrderDetails} />
        <Stack.Screen name="OrderTracking" component={ProtectedOrderTracking} />
        <Stack.Screen name="DeliveryStatus" component={ProtectedDeliveryStatus} />
        <Stack.Screen name="CustomerCare" component={ProtectedCare} />
        <Stack.Screen name="RaiseTicket" component={ProtectedRaiseTicket} />
        <Stack.Screen name="MyTickets" component={ProtectedMyTickets} />
        <Stack.Screen name="WhatsAppSupport" component={ProtectedWhatsApp} />
        <Stack.Screen name="CallSupport" component={ProtectedCallSupport} />
        <Stack.Screen name="Faq" component={ProtectedFaq} />
        <Stack.Screen name="Notifications" component={ProtectedNotifications} />
        <Stack.Screen name="Feedback" component={ProtectedFeedback} />
        <Stack.Screen
          name="FeedbackConfirmation"
          component={ProtectedFeedbackConfirmation}
        />
        <Stack.Screen name="AdminHub" component={ProtectedAdminHub} />
        <Stack.Screen name="AdminLogin" component={ProtectedAdminLogin} />
        <Stack.Screen
          name="AdminForgotPassword"
          component={ProtectedAdminForgotPassword}
        />
        <Stack.Screen
          name="AdminDashboard"
          component={ProtectedAdminDashboard}
        />
        <Stack.Screen
          name="AdminAccounts"
          component={ProtectedAdminAccounts}
        />
        <Stack.Screen name="AdminUsers" component={ProtectedAdminUsers} />
        <Stack.Screen
          name="AdminUserLookup"
          component={ProtectedAdminUserLookup}
        />
        <Stack.Screen
          name="AdminUserDetails"
          component={ProtectedAdminUserDetails}
        />
        <Stack.Screen
          name="AdminUserEdit"
          component={ProtectedAdminUserEdit}
        />
        <Stack.Screen name="AdminJapa" component={ProtectedAdminJapa} />
        <Stack.Screen name="AdminMantras" component={ProtectedAdminMantras} />
        <Stack.Screen
          name="AdminMantraCategory"
          component={ProtectedAdminMantraCategory}
        />
        <Stack.Screen
          name="AdminMantraEdit"
          component={ProtectedAdminMantraEdit}
        />
        <Stack.Screen
          name="AdminChallengeCreate"
          component={ProtectedAdminChallengeCreate}
        />
        <Stack.Screen
          name="AdminChallenges"
          component={ProtectedAdminChallenges}
        />
        <Stack.Screen name="AdminRewards" component={ProtectedAdminRewards} />
        <Stack.Screen
          name="AdminRewardStock"
          component={ProtectedAdminRewardStock}
        />
        <Stack.Screen
          name="AdminNotifications"
          component={ProtectedAdminNotifications}
        />
        <Stack.Screen
          name="AdminNotificationAnalytics"
          component={ProtectedAdminNotificationAnalytics}
        />
        <Stack.Screen name="AdminOrders" component={ProtectedAdminOrders} />
        <Stack.Screen
          name="AdminCancelledOrders"
          component={ProtectedAdminCancelledOrders}
        />
        <Stack.Screen
          name="AdminOrderHistory"
          component={ProtectedAdminOrderHistory}
        />
        <Stack.Screen
          name="AdminOrderBlockedUsers"
          component={ProtectedAdminOrderBlockedUsers}
        />
        <Stack.Screen
          name="AdminOutOfDtdcOrders"
          component={ProtectedAdminOutOfDtdcOrders}
        />
        <Stack.Screen
          name="AdminDeliveryPlatforms"
          component={ProtectedAdminDeliveryPlatforms}
        />
        <Stack.Screen
          name="AdminAutopayRequests"
          component={ProtectedAdminAutopayRequests}
        />
        <Stack.Screen name="AdminSeva" component={ProtectedAdminSeva} />
        <Stack.Screen
          name="AdminSevaDetailList"
          component={ProtectedAdminSevaDetailList}
        />
        <Stack.Screen
          name="AdminHomamMasterList"
          component={ProtectedAdminHomamMasterList}
        />
        <Stack.Screen
          name="AdminOutOfApp"
          component={ProtectedAdminOutOfApp}
        />
        <Stack.Screen
          name="AdminTempleReclaim"
          component={ProtectedAdminTempleReclaim}
        />
        <Stack.Screen
          name="AdminTemplePrathistaYantra"
          component={ProtectedAdminTemplePrathistaYantra}
        />
        <Stack.Screen name="AdminMeeting" component={ProtectedAdminMeeting} />
        <Stack.Screen
          name="AdminOrderDetails"
          component={ProtectedAdminOrderDetails}
        />
        <Stack.Screen name="AdminProducts" component={ProtectedAdminProducts} />
        <Stack.Screen name="AdminYantras" component={ProtectedAdminYantras} />
        <Stack.Screen
          name="AdminYantraEdit"
          component={ProtectedAdminYantraEdit}
        />
        <Stack.Screen
          name="AdminSevaCategoryEdit"
          component={ProtectedAdminSevaCategoryEdit}
        />
        <Stack.Screen
          name="AdminSevaCategoryItems"
          component={ProtectedAdminSevaCategoryItems}
        />
        <Stack.Screen
          name="AdminSevaCategoryItemEdit"
          component={ProtectedAdminSevaCategoryItemEdit}
        />
        <Stack.Screen name="AdminBanners" component={ProtectedAdminBanners} />
        <Stack.Screen
          name="AdminActivities"
          component={ProtectedAdminActivities}
        />
        <Stack.Screen
          name="AdminNotificationTemplates"
          component={ProtectedAdminNotificationTemplates}
        />
        <Stack.Screen
          name="AdminActivityAnalytics"
          component={ProtectedAdminActivityAnalytics}
        />
        <Stack.Screen
          name="AdminTop10List"
          component={ProtectedAdminTop10List}
        />
        <Stack.Screen name="AdminTodos" component={ProtectedAdminTodos} />
        <Stack.Screen
          name="AdminBannerAnalytics"
          component={ProtectedAdminBannerAnalytics}
        />
        <Stack.Screen
          name="AdminHomamAnalytics"
          component={ProtectedAdminHomamAnalytics}
        />
        <Stack.Screen
          name="AdminAnnaAnalytics"
          component={ProtectedAdminAnnaAnalytics}
        />
        <Stack.Screen name="AdminPayments" component={ProtectedAdminPayments} />
        <Stack.Screen
          name="AdminPaymentDetail"
          component={ProtectedAdminPaymentDetail}
        />
        <Stack.Screen
          name="AdminAnnadanam"
          component={ProtectedAdminAnnadanam}
        />
        <Stack.Screen
          name="AdminBaanalingam"
          component={ProtectedAdminBaanalingam}
        />
        <Stack.Screen
          name="AdminNithyaHomam"
          component={ProtectedAdminNithyaHomam}
        />
        <Stack.Screen name="AdminSupport" component={ProtectedAdminSupport} />
        <Stack.Screen name="AdminFeedback" component={ProtectedAdminFeedback} />
        <Stack.Screen
          name="AdminFeedbackDetails"
          component={ProtectedAdminFeedbackDetails}
        />
        <Stack.Screen
          name="AdminAnalyticsDashboard"
          component={ProtectedAdminAnalyticsDashboard}
        />
        <Stack.Screen
          name="AdminUserDemographics"
          component={ProtectedAdminUserDemographics}
        />
        <Stack.Screen
          name="AdminJapaAnalytics"
          component={ProtectedAdminJapaAnalytics}
        />
        <Stack.Screen
          name="AdminSamuhikaAnalytics"
          component={ProtectedAdminSamuhikaAnalytics}
        />
        <Stack.Screen
          name="AdminChallengeAnalytics"
          component={ProtectedAdminChallengeAnalytics}
        />
        <Stack.Screen
          name="AdminDonationAnalytics"
          component={ProtectedAdminDonationAnalytics}
        />
        <Stack.Screen
          name="AdminFestivalAnalytics"
          component={ProtectedAdminFestivalAnalytics}
        />
        <Stack.Screen
          name="AdminLanguages"
          component={ProtectedAdminLanguages}
        />
        <Stack.Screen
          name="AdminMultilingualContent"
          component={ProtectedAdminMultilingualContent}
        />
        <Stack.Screen
          name="AdminRegionAnalytics"
          component={ProtectedAdminRegionAnalytics}
        />
        <Stack.Screen
          name="AdminExportReports"
          component={ProtectedAdminExportReports}
        />
        <Stack.Screen
          name="AdminDobDetails"
          component={ProtectedAdminDobDetails}
        />
        <Stack.Screen name="AdminMore" component={ProtectedAdminMore} />
        <Stack.Screen name="AdminGallery" component={ProtectedAdminGallery} />
        <Stack.Screen
          name="AdminGalleryCategory"
          component={ProtectedAdminGalleryCategory}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default AppNavigator;
