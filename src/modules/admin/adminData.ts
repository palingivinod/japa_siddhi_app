export type AdminUserStatus = 'Active' | 'Blocked';

export type AdminUser = {
  id: string;
  userCode?: string;
  name: string;
  japaCount: number;
  status: AdminUserStatus;
  mobile: string;
  email?: string;
  mobileCountryCode?: string;
  mobileNumber?: string;
  appVersion?: string;
  /** Registration day in IST, YYYY-MM-DD. */
  enrolledOn?: string;
};

export type AdminMantra = {
  id: string;
  name: string;
  subtitle: string;
  active: boolean;
  target?: number;
};

export type AdminChallengeStatus = 'Active' | 'Inactive';

export type AdminChallengeProgressBuckets = {
  pct0: number;
  pct1to25: number;
  pct26to50: number;
  pct51to75: number;
  pct76to99: number;
  pct100: number;
};

export type AdminChallenge = {
  id: string;
  title: string;
  detail: string;
  status: AdminChallengeStatus;
  active?: boolean;
  description?: string;
  targetValue?: number;
  rewardName?: string;
  rewardIds?: string[];
  startDate?: string;
  endDate?: string;
  participants?: number;
  completed?: number;
  completionRate?: number;
  avgProgress?: number;
  progressBuckets?: AdminChallengeProgressBuckets;
};

export type AdminReward = {
  id: string;
  name: string;
  description?: string;
  eligibilityCriteria?: number;
  unlockMode?: 'fixed' | 'relative';
  /** Claim order ID prefix (e.g. BL, MSC) — editable by admin. */
  orderPrefix?: string | null;
  stock?: number;
  inStock?: boolean;
  adminMarkedOos?: boolean;
  imageUrl?: string | null;
};

export type AdminDashboardStats = {
  users: number;
  japa: number;
  orders: number;
  donationsLabel: string;
};

const ADMIN_CONTROL_ITEMS_RAW: Array<{
  title: string;
  route?: string;
}> = [
  {title: 'Analytics Dashboard', route: 'AdminAnalyticsDashboard'},
  {title: 'Daily Activities', route: 'AdminActivities'},
  {title: 'Daily Activities Analytics', route: 'AdminActivityAnalytics'},
  {title: 'Autopay Requests', route: 'AdminAutopayRequests'},
  {title: 'Banner Analytics', route: 'AdminBannerAnalytics'},
  {title: 'Banner Management', route: 'AdminBanners'},
  {title: 'Cancelled Orders', route: 'AdminCancelledOrders'},
  {title: 'Challenge Analytics', route: 'AdminChallengeAnalytics'},
  {title: 'Challenge Creation', route: 'AdminChallengeCreate'},
  {title: 'Challenge Management', route: 'AdminChallenges'},
  {title: 'Configure Rewards', route: 'AdminRewards'},
  {title: 'Donation Analytics', route: 'AdminDonationAnalytics'},
  {title: 'Feedback', route: 'AdminFeedback'},
  {title: 'Festival Analytics', route: 'AdminFestivalAnalytics'},
  {title: 'Gallery', route: 'AdminGallery'},
  {title: 'Japa Analytics', route: 'AdminJapaAnalytics'},
  {title: 'Japa Management', route: 'AdminJapa'},
  {title: 'Samuhika Japa Analytics', route: 'AdminSamuhikaAnalytics'},
  {title: 'Meeting Management', route: 'AdminMeeting'},
  {title: 'Anna Santharpana Analytics', route: 'AdminAnnaAnalytics'},
  {title: 'Nithya Homam Analytics', route: 'AdminHomamAnalytics'},
  {title: 'Notification Analytics', route: 'AdminNotificationAnalytics'},
  {title: 'Notification Management', route: 'AdminNotifications'},
  {title: 'Notification Templates', route: 'AdminNotificationTemplates'},
  {title: 'Order Blocked Users', route: 'AdminOrderBlockedUsers'},
  {title: 'Order History', route: 'AdminOrderHistory'},
  {title: 'Orders', route: 'AdminOrders'},
  {title: 'Delivery Platforms', route: 'AdminDeliveryPlatforms'},
  {title: 'Out of DTDC', route: 'AdminOutOfDtdcOrders'},
  {title: 'Payments', route: 'AdminPayments'},
  {title: 'Seva Hub Stock', route: 'AdminProducts'},
  {title: 'Support Tickets', route: 'AdminSupport'},
  {title: 'Todo List', route: 'AdminTodos'},
  {title: 'Top 10 List', route: 'AdminTop10List'},
  {title: 'User Demographics', route: 'AdminUserDemographics'},
  {title: 'User Lookup', route: 'AdminUserLookup'},
  {title: 'User Management', route: 'AdminUsers'},
];

/** Admin dashboard modules — always A→Z by title. */
export const ADMIN_CONTROL_ITEMS = [...ADMIN_CONTROL_ITEMS_RAW].sort((a, b) =>
  a.title.localeCompare(b.title, undefined, {sensitivity: 'base'}),
);

export const ADMIN_USERS: AdminUser[] = [];

export const ADMIN_MANTRAS: AdminMantra[] = [];

export const ADMIN_CHALLENGES: AdminChallenge[] = [];

export const ADMIN_REWARDS: AdminReward[] = [];

export type AdminProduct = {
  id: string;
  name: string;
  price?: number;
  stock: number;
};

export type AdminBannerStatus = 'Active' | 'Scheduled' | 'Blocked';

export type AdminBanner = {
  id: string;
  title: string;
  subtitle?: string;
  module: string;
  status: AdminBannerStatus;
  startsAt?: string;
  expiresAt?: string;
  description?: string;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  linkUrl?: string;
  linkLabel?: string;
  translations?: Record<
    string,
    {title?: string; subtitle?: string; description?: string}
  >;
};

export type AdminOrderStatus =
  | 'Under Review'
  | 'Called Devotee'
  | 'Sankalp Taken'
  | 'Confirmed'
  | 'Processing'
  | 'Packing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export type AdminOrderGroup = 'normal' | 'reward' | 'other';

export type AdminOrder = {
  id: string;
  orderNo: string;
  /** Admin-only per-item running count (1, 2, 3…). Not shown to devotees. */
  itemSequence?: number | null;
  product: string;
  customer: string;
  status: AdminOrderStatus;
  date?: string;
  createdAt?: string;
  orderGroup?: AdminOrderGroup;
  orderType?: string;
  orderSource?: string;
  rewardName?: string;
  customerMobile?: string;
  mobileCountryCode?: string;
  mobileNumber?: string;
  remarks?: string;
  adminNote?: string;
  adminNoteAt?: string;
  cancelReason?: string;
  cancelledBy?: string;
  userId?: number | null;
  userCode?: string;
  userReceived?: boolean;
  userReceivedAt?: string;
  /** Admin status timeline from order_status_events. */
  statusHistory?: Array<{
    status: string;
    statusCode?: string;
    at: string;
  }>;
};

export type AdminPaymentRow = {
  id: string;
  label: string;
  amount: string;
  status: 'Sent' | 'Pending';
};

export const ADMIN_PRODUCTS: AdminProduct[] = [];

export const ADMIN_BANNERS: AdminBanner[] = [];

export const ADMIN_ORDERS: AdminOrder[] = [];

export const ADMIN_PAYMENTS: AdminPaymentRow[] = [
  {id: '1', label: 'Today', amount: '₹0', status: 'Pending'},
  {id: '2', label: 'This week', amount: '₹0', status: 'Pending'},
  {id: '3', label: 'This month', amount: '₹0', status: 'Pending'},
  {id: '4', label: 'Refunds', amount: '₹0', status: 'Sent'},
];

export type AdminAnnadanamItem = {
  id: string;
  title: string;
  subtitle: string;
  active: boolean;
};

export type AdminBaanalingamStatus = 'Sent' | 'Pending' | 'Delivered';

export type AdminBaanalingamItem = {
  id: string;
  code: string;
  name: string;
  status: AdminBaanalingamStatus;
};

export type AdminHomamStatus = 'Pending' | 'Active' | 'Inactive';

export type AdminHomamItem = {
  id: string;
  code: string;
  name: string;
  stage: string;
  status: AdminHomamStatus;
  mobile?: string;
  utr?: string;
  /** Enrollment / payment submitted time (ISO or SQL datetime). */
  createdAt?: string;
};

export type AdminTicketStatus = 'Open' | 'In progress' | 'Solved' | 'Pending' | 'Resolved';

export type AdminTicket = {
  id: string;
  code: string;
  userId?: string | number | null;
  userName?: string;
  subject: string;
  message?: string;
  screenshotUrl?: string | null;
  adminReply?: string | null;
  status: AdminTicketStatus | string;
};

export type AdminFeedback = {
  id: string;
  name: string;
  userId?: string;
  userCode?: string;
  mobileNumber?: string;
  japaCount?: number;
  rating: string;
  comment: string;
  videoUrl?: string | null;
  status: AdminTicketStatus;
  createdAt?: string;
};

export const ADMIN_ANNADANAM: AdminAnnadanamItem[] = [
  {
    id: '1',
    title: 'Japa Annadanam',
    subtitle: 'Milestone participation',
    active: true,
  },
  {
    id: '2',
    title: 'General Annadanam',
    subtitle: 'Donations',
    active: true,
  },
  {
    id: '3',
    title: 'Campaigns',
    subtitle: 'Festival campaigns',
    active: true,
  },
];

export const ADMIN_BAANALINGAM: AdminBaanalingamItem[] = [];

export const ADMIN_NITHYA_HOMAM: AdminHomamItem[] = [];

export const ADMIN_TICKETS: AdminTicket[] = [
  {
    id: '1',
    code: '#T1021',
    subject: 'Reward stock question',
    status: 'Pending',
  },
  {
    id: '2',
    code: '#T1020',
    subject: 'Payment confirmation',
    status: 'Pending',
  },
  {
    id: '3',
    code: '#T1019',
    subject: 'Japa progress',
    status: 'Resolved',
  },
];

export const ADMIN_FEEDBACK: AdminFeedback[] = [
  {
    id: '1',
    name: 'Ananya',
    rating: '5/5',
    comment: 'Excellent',
    status: 'Resolved',
  },
  {
    id: '2',
    name: 'Suresh',
    rating: '4/5',
    comment: 'Smooth',
    status: 'Resolved',
  },
  {
    id: '3',
    name: 'Meera',
    rating: '4/5',
    comment: 'More mantras',
    status: 'Pending',
  },
];

export type AdminLanguage = {
  id: string;
  name: string;
  active: boolean;
};

export type AdminContentItem = {
  id: string;
  title: string;
  languages: string;
};

export type AdminExportReport = {
  id: string;
  title: string;
  subtitle: string;
};

export const ADMIN_LANGUAGES: AdminLanguage[] = [
  {id: '1', name: 'English', active: true},
  {id: '2', name: 'Telugu', active: true},
  {id: '3', name: 'Hindi', active: true},
  {id: '4', name: 'Kannada', active: true},
  {id: '5', name: 'Tamil', active: true},
  {id: '6', name: 'Malayalam', active: true},
];

export const ADMIN_CONTENT_ITEMS: AdminContentItem[] = [
  {
    id: '1',
    title: 'Home banners',
    languages: 'English / Telugu / Hindi',
  },
  {
    id: '2',
    title: 'Japa mantras',
    languages: 'English / Telugu',
  },
  {
    id: '3',
    title: 'Challenges',
    languages: 'English / Hindi',
  },
  {
    id: '4',
    title: 'Notifications',
    languages: 'All enabled languages',
  },
];

export const ADMIN_EXPORT_REPORTS: AdminExportReport[] = [
  {id: '1', title: 'User Reports', subtitle: 'Users and demographics'},
  {
    id: '2',
    title: 'Japa Reports',
    subtitle:
      'S.No, name, date, japa name, japa count + total across all mantras',
  },
  {
    id: '3',
    title: 'Challenge Reports',
    subtitle: 'Joined, completed, progress & Excel per challenge',
  },
];

export const findAdminUser = (id?: string) =>
  ADMIN_USERS.find(user => user.id === id);

export const findAdminOrder = (id?: string) =>
  ADMIN_ORDERS.find(order => order.id === id);
