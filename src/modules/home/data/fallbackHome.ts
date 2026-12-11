import {HomeResponse} from '../types/home';

const fallbackHome: HomeResponse = {
  banner: {
    id: 1,
    title: 'Welcome to Japa Siddhi',
    subtitle:
      'Begin your spiritual journey with daily mantra chanting and devotion.',
    imageUrl: '',
    buttonText: 'Start Japa',
    buttonAction: 'CHANT',
  },
  globalJapaCount: {
    totalCount: 0,
    userCount: 0,
  },
  upcomingFestival: null,
  quickActions: [
    {
      id: 1,
      title: 'Japa Chanting',
      description: 'Community, private, and challenge japa',
      icon: 'japa',
      route: 'CHANT',
    },
    {
      id: 2,
      title: 'Baana Lingam',
      description: 'Apply for Baana Lingam distribution',
      icon: 'banalingam',
      route: 'BAANALINGAM',
    },
    {
      id: 3,
      title: 'Annadanam',
      description: 'Sponsor food seva and offerings',
      icon: 'donation',
      route: 'DONATE',
    },
    {
      id: 4,
      title: 'Nithya Homam',
      description: 'Enroll for daily homam',
      icon: 'festivals',
      route: 'NITHYA_HOMAM',
    },
    {
      id: 5,
      title: 'Rama Koti Books',
      description: 'Request a book',
      icon: 'ramakoti',
      route: 'RAMAKOTI_BOOKS',
    },
    {
      id: 6,
      title: 'Homa Bhasmam',
      description: 'Request Dhaarana Bhasmam',
      icon: 'homa_bhasma',
      route: 'HOMA_BHASMA',
    },
    {
      id: 7,
      title: 'Bhirava Pendent',
      description: 'Request a pendent',
      icon: 'birava_pendant',
      route: 'BIRAVA_PENDANT',
    },
    {
      id: 8,
      title: 'Yantras',
      description: 'Request sacred yantras',
      icon: 'yantras',
      route: 'YANTRAS',
    },
    {
      id: 9,
      title: 'Customer Care',
      description: 'Tickets, WhatsApp, and FAQ',
      icon: 'customer_care',
      route: 'CUSTOMER_CARE',
    },
  ],
};

export default fallbackHome;
