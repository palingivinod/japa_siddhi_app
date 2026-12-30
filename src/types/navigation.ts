export type RootStackParamList = {
  Splash: undefined;
  LanguageSelect: {fromSettings?: boolean} | undefined;
  Login: {forceLoginForm?: boolean} | undefined;
  OtpScreen: {
    phoneNumber: string;
    confirmation?: unknown;
    mobileCountryCode?: string;
    mobileNumber?: string;
    email?: string;
    sentTo?: string;
  };
  WelcomeGift: undefined;
  CompleteProfile: {
    phoneNumber?: string;
    email?: string;
    mobileCountryCode?: string;
    mobileNumber?: string;
  };
  Home: undefined;
  JapaHub: undefined;
  YourJapas: undefined;
  SevaHub: undefined;
  Chant:
    | {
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
        postedCount?: number;
        todayCompletedCount?: number;
        dailyTarget?: number;
        challengeMantra?: string;
        fromHome?: boolean;
        recentOnly?: boolean;
      }
    | undefined;
  Challenges: undefined;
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
  Festivals: undefined;
  Progress: undefined;
  Profile: undefined;
  PersonalDetails:
    | {profile?: any; startEditing?: boolean; fromHomeGate?: boolean}
    | undefined;
  SpiritualDetails: {profile?: any} | undefined;
  Settings: undefined;
  Calendar: {date?: string} | undefined;
  CalendarDay: {date: string};
  CalendarTask: {date: string; clientId?: string; time?: string};
  AvailableRewards: undefined;
  Rewards: undefined;
  BanaLingam: undefined;
  NithyaHomam: undefined;
  CommunityJapa:
    | {
        categoryCode?: string;
        mantraId?: number;
      }
    | undefined;
  RamakotiBooks: undefined;
  HomaBhasma: undefined;
  BiravaPendant: undefined;
  ShivakotiBooks: undefined;
  GouMayaBhasma: undefined;
  Orders: undefined;
  OrderDetails: {order?: any} | undefined;
  CustomerCare: undefined;
  Faq: undefined;
  Notifications: {highlightId?: string | number} | undefined;
  Feedback: undefined;
  PrivacyPolicy: undefined;
  TransactionHistory: undefined;
  AdminSeva: undefined;
  AdminSevaDetailList:
    | {
        type?: 'ANNADANAM' | 'NITHYA_HOMAM';
        title?: string;
      }
    | undefined;
  AdminHomamMasterList: undefined;
  GeneralAnnadanam: undefined;
  JapaAnnadanam: undefined;
  PaymentConfirmation: any;
  MonthlySupportThankYou: any;
  MilestoneNotifications: undefined;
  SharedNotification: {slug: string} | undefined;
  ChallengeDetails: {id?: number} | undefined;
  ChallengeRewardSelect: {id?: number} | undefined;
  MantraSelect: any;
  AdminOutOfApp:
    | {
        type?: 'HOMAM' | 'ANNADANAM';
        title?: string;
      }
    | undefined;
  AdminMeeting: undefined;
};
