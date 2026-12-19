import React, {useCallback, useMemo, useState} from 'react';
import {
  Alert,
  Image,
  NativeModules,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import Clipboard from 'react-native/Libraries/Components/Clipboard/Clipboard';

import AppIcon, {AppIconName} from '../../components/icons/AppIcon';
import {PLAYSTORE_URL} from '../../constants/app';
import {useLanguage} from '../../i18n/LanguageContext';
import {
  BookingScreen,
  publicBookingUrlForScreen,
} from '../../navigation/bookingDeepLinks';
import {useTabSwipe} from '../../navigation/useTabSwipe';
import apiService from '../../services/apiService';
import {resolveMediaUrl} from '../../services/profilePhoto';
import {getReadCache, READ_TTL_MS, setReadCache} from '../../services/readCache';
import Colors from '../../theme/colors';
import {gateBaanalingamSevaPress} from '../../utils/baanalingamSevaGate';
import {getLocalizedYantra} from '../../utils/localizedContent';
import {
  isSevaOfferingInStock,
  isSevaStockRoute,
  SevaOfferingsStockMap,
} from '../../utils/sevaOfferingsStock';
import AppHeader from '../common/AppHeader';
import BottomTabs from '../common/BottomTabs';

type SevaItem = {
  icon?: AppIconName;
  emoji?: string;
  title: string;
  /** Short name for OOS popup (without free-of-cost suffix). */
  itemName: string;
  sub: string;
  route:
    | BookingScreen
    | 'Yantras'
    | 'SevaHubCatalog'
    | 'SevaHubForm'
    | 'TemplePrathistaYantras';
  stockKey?: string;
  categoryId?: string;
  categoryKey?: string;
  categoryName?: string;
  productId?: string;
  productJapaUnlockCount?: number;
  imageUrl?: string;
};

const buildAllSevaShareText = (items: SevaItem[]) => {
  const lines = [
    '🙏 Japa Siddhi – Bilva Patra Trust — Spiritual Services 🙏',
    '',
    'Book / request seva in the Japa Siddhi app:',
    '',
  ];
  items.forEach(item => {
    lines.push(item.title);
    if (item.route !== 'SevaHubCatalog' && item.route !== 'Yantras') {
      lines.push(publicBookingUrlForScreen(item.route as BookingScreen));
    } else {
      lines.push(publicBookingUrlForScreen('SevaHub'));
    }
    lines.push('');
  });
  lines.push('Download app:');
  lines.push(PLAYSTORE_URL);
  return lines.join('\n');
};

const SevaHubScreen = () => {
  const navigation = useNavigation<any>();
  const {t, language} = useLanguage();
  const [annadanamEnabled, setAnnadanamEnabled] = useState(true);
  const [sevaStock, setSevaStock] = useState<SevaOfferingsStockMap>({});
  const [customCategories, setCustomCategories] = useState<any[]>([]);
  const [lekhanaProducts, setLekhanaProducts] = useState<any[]>([]);
  const tabSwipe = useTabSwipe('SevaHub');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const cached = getReadCache<{
        annadanamEnabled: boolean;
        sevaStock: SevaOfferingsStockMap;
        customCategories?: any[];
      }>('seva:hub');
      if (cached) {
        setAnnadanamEnabled(cached.annadanamEnabled);
        setSevaStock(cached.sevaStock || {});
        setCustomCategories(cached.customCategories || []);
      }
      Promise.all([
        apiService.get('/annadanam/visibility').catch(() => null),
        apiService.get('/home/seva-offerings-stock').catch(() => null),
        apiService.get('/home/seva-hub-categories').catch(() => null),
      ]).then(([visibilityRes, stockRes, categoriesRes]) => {
        if (!active) {
          return;
        }
        const nextEnabled =
          visibilityRes?.data?.data?.any !== false;
        const nextStock = stockRes?.data?.data || {};
        const nextCategories = Array.isArray(categoriesRes?.data?.data)
          ? categoriesRes.data.data
          : [];
        setAnnadanamEnabled(nextEnabled);
        setSevaStock(nextStock);
        setCustomCategories(nextCategories);
        const lekhanaCat = nextCategories.find((c: any) => {
          const nm = String(c?.name || '').toLowerCase();
          return nm.includes('lekhana') || nm.includes('grandh');
        });
        if (lekhanaCat?.id) {
          apiService
            .get(
              `/home/seva-hub-categories/${encodeURIComponent(String(lekhanaCat.id))}/products`,
            )
            .then(pRes => {
              if (!active) return;
              const prods: any[] = Array.isArray(pRes?.data?.data?.products)
                ? pRes.data.data.products
                : [];
              setLekhanaProducts(prods);
            })
            .catch(() => {});
        }
        setReadCache(
          'seva:hub',
          {
            annadanamEnabled: nextEnabled,
            sevaStock: nextStock,
            customCategories: nextCategories,
          },
          READ_TTL_MS,
        );
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const freeOfCostBracket = `(${t('freeOfCost')})`;

  const items = useMemo(() => {
    const all: SevaItem[] = [
      {
        icon: 'banalingam' as AppIconName,
        title: `${t('tileBaanalingam')} ${freeOfCostBracket}`,
        itemName: t('tileBaanalingam'),
        sub: t('tileBaanalingamSub'),
        route: 'BanaLingam',
      },
      {
        icon: 'annaSeva' as AppIconName,
        title: t('tileAnnadanam'),
        itemName: t('tileAnnadanam'),
        sub: t('tileAnnadanamSub'),
        route: 'Donate',
      },
      {
        icon: 'biravaPendant' as AppIconName,
        title: `${t('tileBirava')} ${freeOfCostBracket}`,
        itemName: t('tileBirava'),
        sub: t('tileBiravaSub'),
        route: 'BiravaPendant',
      },
      {
        icon: 'homam' as AppIconName,
        title: t('tileNithyaHomam'),
        itemName: t('tileNithyaHomam'),
        sub: t('tileNithyaHomamSub'),
        route: 'NithyaHomam',
      },
      {
        icon: 'ramakoti' as AppIconName,
        title: `${t('tileRamakoti')} ${freeOfCostBracket}`,
        itemName: t('tileRamakoti'),
        sub: t('tileRamakotiSub'),
        route: 'RamakotiBooks',
      },
      {
        icon: 'shivakoti' as AppIconName,
        title: `${t('tileShivakoti')} ${freeOfCostBracket}`,
        itemName: t('tileShivakoti'),
        sub: t('tileShivakotiSub'),
        route: 'ShivakotiBooks',
      },
      {
        icon: 'homaBhasma' as AppIconName,
        title: `${t('tileHomaBhasma')} ${freeOfCostBracket}`,
        itemName: t('tileHomaBhasma'),
        sub: t('tileHomaBhasmaSub'),
        route: 'HomaBhasma',
      },
      {
        icon: 'gouMayaBhasma' as AppIconName,
        title: `${t('tileGouMayaBhasma')} ${freeOfCostBracket}`,
        itemName: t('tileGouMayaBhasma'),
        sub: t('tileGouMayaBhasmaSub'),
        route: 'GouMayaBhasma',
      },
      {
        icon: 'yantras' as AppIconName,
        title: `${t('tileYantras')} ${freeOfCostBracket}`,
        itemName: t('tileYantras'),
        sub: t('tileYantrasSub'),
        route: 'Yantras',
      },
      {
        icon: 'templePrathistaYantra' as AppIconName,
        title: `${t('templePrathistaYantras')} ${freeOfCostBracket}`,
        itemName: t('templePrathistaYantras'),
        sub: t('templePrathistaYantrasSub'),
        route: 'TemplePrathistaYantras',
      },
    ];
    customCategories.forEach(category => {
      const catNameLower = String(category.name || '').toLowerCase();
      const isLekhana =
        catNameLower.includes('lekhana') || catNameLower.includes('grandh');
      if (isLekhana && lekhanaProducts.length > 0) {
        lekhanaProducts.forEach(product => {
          const localizedProd = getLocalizedYantra(
            {
              title: product.title,
              description: product.description,
              translations: product.translations,
            },
            language,
          );
          const prodName =
            localizedProd.title || String(product.title || 'Seva item');
          all.push({
            icon: 'ramakoti' as AppIconName,
            title: `${prodName} ${freeOfCostBracket}`,
            itemName: prodName,
            sub: localizedProd.description || t('tileLekhanaGrandhaluSub'),
            route: 'SevaHubForm',
            stockKey: String(category.key || ''),
            categoryId: String(category.id || ''),
            categoryKey: String(category.key || ''),
            categoryName: String(category.name || 'Lekhana Grandhalu'),
            productId: String(product.id || ''),
            productJapaUnlockCount: Number(product.japaUnlockCount || 0),
            imageUrl: String(product.imageUrl || category.imageUrl || ''),
          });
        });
        return;
      }
      const localized = getLocalizedYantra(
        {
          title: category.name,
          description: category.description,
          translations: category.translations,
        },
        language,
      );
      const name = localized.title || String(category.name || 'Seva item');
      all.push({
        icon: 'yantras' as AppIconName,
        title: `${name} ${freeOfCostBracket}`,
        itemName: name,
        sub: localized.description || t('tileYantrasSub'),
        route: 'SevaHubCatalog',
        stockKey: String(category.key || ''),
        categoryId: String(category.id || ''),
        categoryKey: String(category.key || ''),
        imageUrl: String(category.imageUrl || ''),
      });
    });
    return all
      .filter(item => item.route !== 'Donate' || annadanamEnabled)
      .sort((a, b) =>
        a.itemName.localeCompare(b.itemName, undefined, {sensitivity: 'base'}),
      );
  }, [t, language, annadanamEnabled, freeOfCostBracket, customCategories, lekhanaProducts]);

  const onSevaPress = (item: SevaItem) => {
    const stockRoute = item.stockKey || item.route;
    if (
      isSevaStockRoute(stockRoute) &&
      !isSevaOfferingInStock(sevaStock, item.route, item.stockKey)
    ) {
      Alert.alert(
        t('outOfStockTitle') || 'Out of Stock',
        t('sevaItemOutOfStockSoon', {item: item.itemName}) ||
          `${item.itemName} is not available right now. It will be in stock soon.`,
        [{text: t('ok') || 'OK'}],
      );
      return;
    }
    if (item.route === 'BanaLingam') {
      void gateBaanalingamSevaPress({
        t,
        onAllow: () => navigation.navigate(item.route),
        onAlreadyOrderedOk: () => navigation.navigate('SevaHub'),
      });
      return;
    }
    if (item.route === 'SevaHubForm') {
      navigation.navigate('SevaHubForm', {
        sevaCategoryId: item.categoryId,
        sevaCategoryKey: item.categoryKey,
        sevaCategoryName: item.categoryName || item.itemName,
        sevaProductId: item.productId,
        sevaProductTitle: item.itemName,
        sevaProductDescription: item.sub,
        sevaProductImageUrl: item.imageUrl,
        sevaProductJapaUnlockCount: item.productJapaUnlockCount,
      });
      return;
    }
    if (item.route === 'SevaHubCatalog') {
      navigation.navigate('SevaHubCatalog', {
        categoryId: item.categoryId,
        categoryKey: item.categoryKey,
        categoryName: item.itemName,
      });
      return;
    }
    navigation.navigate(item.route);
  };

  const handleShareAllSevas = async () => {
    const message = buildAllSevaShareText(items);
    try {
      (Clipboard as {setString?: (value: string) => void}).setString?.(message);
      if (Platform.OS === 'android') {
        ToastAndroid.show(
          t('copiedToClipboard') || 'Details copied to clipboard!',
          ToastAndroid.SHORT,
        );
      }
    } catch {
      // ignore
    }

    try {
      if (Platform.OS === 'android' && NativeModules.AppShare?.shareLogo) {
        await NativeModules.AppShare.shareLogo(message);
        return;
      }
      await Share.share(
        Platform.OS === 'ios'
          ? {url: PLAYSTORE_URL, message}
          : {title: 'Japa Siddhi - Spiritual Services', message},
      );
    } catch (err: any) {
      try {
        await Share.share({
          title: 'Japa Siddhi - Spiritual Services',
          message,
        });
      } catch (fallbackErr: any) {
        if (
          fallbackErr?.message &&
          !/dismiss|cancel/i.test(String(fallbackErr.message))
        ) {
          Alert.alert(
            t('shareDetailsTitle') || 'Share',
            t('shareDetailsClipboardHint') ||
              'Details were copied. Paste them in WhatsApp or any app.',
          );
        }
      }
    }
  };

  return (
    <SafeAreaView
      style={styles.container}
      edges={['top', 'bottom', 'left', 'right']}
      {...tabSwipe.panHandlers}>
      <View style={styles.body}>
        <AppHeader title="Seva" />
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          removeClippedSubviews={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled">
          <View style={styles.headingRow}>
            <Text style={styles.heading}>{t('spiritualServices')}</Text>
            <TouchableOpacity
              onPress={handleShareAllSevas}
              activeOpacity={0.7}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              accessibilityRole="button"
              accessibilityLabel={t('share') || 'Share'}>
              <Text style={styles.shareLink}>{t('share') || 'Share'}</Text>
            </TouchableOpacity>
          </View>
          {items.map(item => {
            const outOfStock =
              isSevaStockRoute(item.stockKey || item.route) &&
              !isSevaOfferingInStock(sevaStock, item.route, item.stockKey);
            return (
              <TouchableOpacity
                key={item.productId || item.categoryId || item.route}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => onSevaPress(item)}>
                <View style={styles.dot}>
                  {item.imageUrl ? (
                    <Image
                      source={{
                        uri: resolveMediaUrl(item.imageUrl) || undefined,
                      }}
                      style={styles.tileImage}
                      resizeMode="cover"
                    />
                  ) : item.emoji ? (
                    <Text style={styles.emoji}>{item.emoji}</Text>
                  ) : (
                    <AppIcon
                      name={item.icon || 'bowl'}
                      size={44}
                      color={Colors.sacredBrown}
                    />
                  )}
                </View>
                <View style={styles.copy}>
                  <Text style={styles.title}>{item.title}</Text>
                  {outOfStock ? (
                    <Text style={styles.oos}>{t('outOfStockTitle') || 'Out of Stock'}</Text>
                  ) : (
                    <Text style={styles.sub}>{item.sub}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
      <BottomTabs active="SevaHub" />
    </SafeAreaView>
  );
};

export default SevaHubScreen;

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Colors.background},
  body: {flex: 1, paddingHorizontal: 12},
  scrollContent: {paddingBottom: 36},
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 12,
  },
  heading: {
    flex: 1,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  shareLink: {
    flexShrink: 0,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  dot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F3E2C6',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  copy: {flex: 1, paddingVertical: 1, minWidth: 0},
  emoji: {fontSize: 22},
  tileImage: {width: '100%', height: '100%'},
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  sub: {
    marginTop: 2,
    color: '#4A3B2C',
    fontSize: 13,
    lineHeight: 18,
    includeFontPadding: true,
  },
  oos: {
    marginTop: 2,
    color: '#B45309',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    includeFontPadding: true,
  },
});
