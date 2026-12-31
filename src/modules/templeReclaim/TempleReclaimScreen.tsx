import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import apiService, { getApiError } from '../../services/apiService';
import { resolveMediaUrl } from '../../services/profilePhoto';
import { getStoredUser } from '../../services/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ScreenLayout from '../common/ScreenLayout';
import KeyboardSheetBackdrop, {
  useKeyboardHeight,
} from '../../components/KeyboardSheetBackdrop';
import { useSheetBottomPad } from '../../utils/safeArea';
import { openLocation } from '../../utils/openLocation';
import { startAppPayment } from '../payments/startAppPayment';
import {openWebLink} from '../../utils/openWebLink';

export type TempleReclaimItem = {
  id: number;
  templeName: string;
  description: string;
  address: string;
  location?: string;
  targetAmount: number;
  collectedAmount: number;
  remainingAmount: number;
  status: 'ONGOING' | 'COMPLETED';
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  imageUrls?: string[];
  videoUrls?: string[];
  audioUrls?: string[];
  donorCount: number;
  createdAt?: string;
  completedAt?: string | null;
};

type PublicDonor = {
  id: number;
  donorName: string;
  donorCity: string;
  amount: number;
  createdAt?: string;
};

const formatRupees = (val: number) =>
  `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;

const TEMPLE_LIST_CACHE_KEY = 'temple_reclaim_list_cache_v1';

const getTempleStatusLabel = (item: TempleReclaimItem) => {
  if (item.status === 'COMPLETED') {
    return 'Completed';
  }
  const target = Number(item.targetAmount || 0);
  const collected = Number(item.collectedAmount || 0);
  const pct = target > 0 ? (collected / target) * 100 : 0;
  if (pct >= 100) {
    return 'Completed';
  }
  if (pct <= 30) {
    return 'Just Started';
  }
  if (pct <= 80) {
    return 'Ongoing';
  }
  return 'Near Completion';
};

const TempleReclaimScreen = () => {
  const {t} = useLanguage();
  const sheetBottomPad = useSheetBottomPad(18);
  const keyboardHeight = useKeyboardHeight();
  const [tab, setTab] = useState<'ONGOING' | 'COMPLETED'>('ONGOING');
  const [ongoing, setOngoing] = useState<TempleReclaimItem[]>([]);
  const [completed, setCompleted] = useState<TempleReclaimItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Show Details + Donate modal
  const detailScrollRef = useRef<ScrollView | null>(null);
  const hasFetchedRef = useRef(false);
  const hasDataRef = useRef(false);
  const [detailItem, setDetailItem] = useState<TempleReclaimItem | null>(null);
  const [payMode, setPayMode] = useState<'FULL' | 'CUSTOM'>('FULL');
  const [customAmount, setCustomAmount] = useState('');
  const [paying, setPaying] = useState(false);

  const scrollDetailToBottom = useCallback(() => {
    setTimeout(() => {
      detailScrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
  }, []);

  useEffect(() => {
    if (keyboardHeight > 0 && detailItem && payMode === 'CUSTOM') {
      scrollDetailToBottom();
    }
  }, [keyboardHeight, detailItem, payMode, scrollDetailToBottom]);

  // View Donors modal
  const [donorsFor, setDonorsFor] = useState<TempleReclaimItem | null>(null);
  const [donors, setDonors] = useState<PublicDonor[]>([]);
  const [donorsLoading, setDonorsLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiService.get('/temple-reclaim');
      const data = res.data?.data || {};
      const nextOngoing = Array.isArray(data.ongoing) ? data.ongoing : [];
      const nextCompleted = Array.isArray(data.completed)
        ? data.completed
        : [];
      hasFetchedRef.current = true;
      hasDataRef.current = true;
      setOngoing(nextOngoing);
      setCompleted(nextCompleted);
      void AsyncStorage.setItem(
        TEMPLE_LIST_CACHE_KEY,
        JSON.stringify({ ongoing: nextOngoing, completed: nextCompleted }),
      ).catch(() => {});
    } catch (err) {
      // A failed background refresh keeps showing the cached list.
      if (!hasDataRef.current) {
        setError(getApiError(err, 'Unable to load temple requests.'));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Show the last fetched list instantly while the fresh fetch runs.
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(TEMPLE_LIST_CACHE_KEY)
      .then(raw => {
        if (cancelled || !raw || hasFetchedRef.current) {
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          const cachedOngoing = Array.isArray(parsed?.ongoing)
            ? parsed.ongoing
            : [];
          const cachedCompleted = Array.isArray(parsed?.completed)
            ? parsed.completed
            : [];
          if (cachedOngoing.length > 0 || cachedCompleted.length > 0) {
            hasDataRef.current = true;
          }
          setOngoing(cachedOngoing);
          setCompleted(cachedCompleted);
        } catch {
          // Ignore a corrupt cache entry; the fetch below will fill the list.
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const openDetails = (item: TempleReclaimItem) => {
    setDetailItem(item);
    setPayMode('FULL');
    setCustomAmount('');
  };

  const openDonors = async (item: TempleReclaimItem) => {
    setDonorsFor(item);
    setDonors([]);
    setDonorsLoading(true);
    try {
      const res = await apiService.get(`/temple-reclaim/${item.id}/donors`);
      const list = res.data?.data?.donors;
      setDonors(Array.isArray(list) ? list : []);
    } catch (err) {
      Alert.alert(t('alertCouldNotLoadDonors'), getApiError(err, 'Could not load donors.'));
    } finally {
      setDonorsLoading(false);
    }
  };

  const handlePay = async () => {
    if (!detailItem || paying) {
      return;
    }
    const remaining = Math.max(0, Math.round(detailItem.remainingAmount));
    if (remaining <= 0) {
      Alert.alert(t('alertTempleAlreadyFunded'), 'This temple request is already fully funded.');
      return;
    }
    const amount =
      payMode === 'FULL'
        ? remaining
        : Math.round(Number(customAmount.replace(/[^\d.]/g, '')));
    if (!Number.isFinite(amount) || amount < 1) {
      Alert.alert(t('alertInvalidAmount'), 'Please enter a valid donation amount.');
      return;
    }
    if (amount > remaining) {
      Alert.alert(
        t('alertAmountExceeds'),
        `Only ${formatRupees(
          remaining,
        )} is remaining for this temple. Please enter up to ${formatRupees(
          remaining,
        )}.`,
      );
      return;
    }

    setPaying(true);
    try {
      const user = await getStoredUser();
      const donorName = String(
        user?.fullName || user?.full_name || user?.firstName || '',
      ).trim();
      const donorPhone = String(
        user?.mobileNumber || user?.mobile_number || user?.phone || '',
      ).trim();
      const donorCity = String(user?.city || '').trim();
      const reqId = detailItem.id;
      const templeTitle = detailItem.templeName;

      await startAppPayment({
        amount,
        purpose: `Temple Reclaim: ${templeTitle}`.slice(0, 80),
        seva: `Temple Reclaim: ${templeTitle}`.slice(0, 80),
        name: donorName,
        phone: donorPhone,
        skipNavigation: true,
        onVerified: async info => {
          const res = await apiService.post(
            `/temple-reclaim/${reqId}/record-payment`,
            {
              amount: info.amount,
              razorpayOrderId: info.orderId,
              razorpayPaymentId: info.paymentId,
              donorName,
              donorCity,
              donorPhone,
            },
          );
          const pending = Boolean(res?.data?.pending);
          setDetailItem(null);
          await load();
          Alert.alert(
            'Thank You! 🙏',
            pending
              ? `Your offering of ${formatRupees(
                  info.amount,
                )} for ${templeTitle} is received. It will reflect in the temple total in a few minutes.`
              : `Your offering of ${formatRupees(
                  info.amount,
                )} for ${templeTitle} has been recorded.`,
          );
        },
      });
    } catch (err) {
      Alert.alert(t('alertCouldNotCompletePayment'), getApiError(err, 'Could not complete payment.'));
    } finally {
      setPaying(false);
    }
  };

  const openMediaUrl = (raw?: string) => {
    const url = resolveMediaUrl(raw || '');
    if (!url) {
      return;
    }
    openWebLink(url).catch(() => {
      Alert.alert(t('alertCouldNotOpenMedia'), 'Unable to open media file.');
    });
  };

  const activeList = tab === 'ONGOING' ? ongoing : completed;
  const hasAnyData = ongoing.length > 0 || completed.length > 0;

  return (
    <ScreenLayout title="Temple Reclaim/Rejuvenate" showBack tab="Home">
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'ONGOING' && styles.tabBtnActive]}
          onPress={() => setTab('ONGOING')}
          activeOpacity={0.85}
        >
          <Text
            style={[styles.tabText, tab === 'ONGOING' && styles.tabTextActive]}
          >
            Ongoing ({ongoing.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'COMPLETED' && styles.tabBtnActive]}
          onPress={() => setTab('COMPLETED')}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.tabText,
              tab === 'COMPLETED' && styles.tabTextActive,
            ]}
          >
            Completed ({completed.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading && hasAnyData ? (
        <ActivityIndicator
          color={Colors.templeGold}
          style={styles.refreshIndicator}
        />
      ) : null}

      {loading && !hasAnyData ? (
        <ActivityIndicator
          color={Colors.templeGold}
          size="large"
          style={styles.loader}
        />
      ) : error && !hasAnyData ? (
        <View style={styles.emptyBox}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => void load()}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : activeList.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {tab === 'ONGOING'
              ? 'No ongoing temple reclaim requests right now.'
              : 'No completed temple reclaim requests yet.'}
          </Text>
        </View>
      ) : (
        activeList.map(item => {
          const pct =
            item.targetAmount > 0
              ? Math.min(
                  100,
                  Math.round((item.collectedAmount / item.targetAmount) * 100),
                )
              : 100;
          const img = resolveMediaUrl(item.imageUrl || '');
          return (
            <View key={item.id} style={styles.card}>
              {img ? (
                <Image
                  source={{ uri: img }}
                  style={styles.cardImage}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>{item.templeName}</Text>
                <View
                  style={[
                    styles.statusPill,
                    item.status === 'COMPLETED'
                      ? styles.statusDone
                      : styles.statusLive,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      item.status === 'COMPLETED'
                        ? styles.statusDoneText
                        : styles.statusLiveText,
                    ]}
                  >
                    {getTempleStatusLabel(item)}
                  </Text>
                </View>
              </View>

              {item.address ? (
                <Text style={styles.cardAddress}>📍 {item.address}</Text>
              ) : null}
              {item.location ? (
                <TouchableOpacity
                  style={styles.locationBtn}
                  onPress={() => openLocation(item.location)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.locationBtnText}>📍 View Location</Text>
                </TouchableOpacity>
              ) : null}

              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>

              <View style={styles.moneyRow}>
                <View style={styles.moneyCol}>
                  <Text style={styles.moneyLabel}>Target</Text>
                  <Text style={styles.moneyValue}>
                    {formatRupees(item.targetAmount)}
                  </Text>
                </View>
                <View style={styles.moneyCol}>
                  <Text style={styles.moneyLabel}>Collected</Text>
                  <Text style={[styles.moneyValue, styles.collectedVal]}>
                    {formatRupees(item.collectedAmount)}
                  </Text>
                </View>
                <View style={styles.moneyCol}>
                  <Text style={styles.moneyLabel}>Remaining</Text>
                  <Text style={[styles.moneyValue, styles.remainingVal]}>
                    {formatRupees(item.remainingAmount)}
                  </Text>
                </View>
              </View>

              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={styles.detailsBtn}
                  onPress={() => openDetails(item)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.detailsBtnText}>Show Details</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.donorsBtn}
                  onPress={() => void openDonors(item)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.donorsBtnText}>
                    View Donors ({item.donorCount})
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}

      {/* Show Details + Donate Modal */}
      <Modal
        visible={Boolean(detailItem)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => !paying && setDetailItem(null)}
      >
        <KeyboardSheetBackdrop style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              styles.fixedSheet,
              { paddingBottom: sheetBottomPad },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={2}>
                {detailItem?.templeName}
              </Text>
              <TouchableOpacity
                onPress={() => !paying && setDetailItem(null)}
                style={styles.closeBtn}
              >
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={detailScrollRef}
              style={styles.fixedSheetScroll}
              contentContainerStyle={{
                paddingBottom: (keyboardHeight > 0 ? 24 : 8) + keyboardHeight,
              }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {(() => {
                const imgs =
                  detailItem?.imageUrls && detailItem.imageUrls.length > 0
                    ? detailItem.imageUrls
                    : detailItem?.imageUrl
                    ? [detailItem.imageUrl]
                    : [];
                if (imgs.length === 0) {
                  return null;
                }
                if (imgs.length === 1) {
                  return (
                    <Image
                      source={{
                        uri: resolveMediaUrl(imgs[0]) || undefined,
                      }}
                      style={styles.detailImage}
                      resizeMode="cover"
                    />
                  );
                }
                return (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.detailGallery}
                    contentContainerStyle={styles.detailGalleryContent}
                  >
                    {imgs.map((u, idx) => (
                      <Image
                        key={`${u}_${idx}`}
                        source={{ uri: resolveMediaUrl(u) || undefined }}
                        style={styles.detailGalleryImage}
                        resizeMode="cover"
                      />
                    ))}
                  </ScrollView>
                );
              })()}

              {detailItem?.address ? (
                <Text style={styles.detailAddress}>
                  📍 {detailItem.address}
                </Text>
              ) : null}
              {detailItem?.location ? (
                <TouchableOpacity
                  style={styles.locationBtn}
                  onPress={() => openLocation(detailItem.location)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.locationBtnText}>📍 View Location</Text>
                </TouchableOpacity>
              ) : null}

              {detailItem?.description ? (
                <Text style={styles.detailDesc}>{detailItem.description}</Text>
              ) : null}

              {(() => {
                const vids =
                  detailItem?.videoUrls && detailItem.videoUrls.length > 0
                    ? detailItem.videoUrls
                    : detailItem?.videoUrl
                    ? [detailItem.videoUrl]
                    : [];
                const auds =
                  detailItem?.audioUrls && detailItem.audioUrls.length > 0
                    ? detailItem.audioUrls
                    : detailItem?.audioUrl
                    ? [detailItem.audioUrl]
                    : [];
                if (vids.length === 0 && auds.length === 0) {
                  return null;
                }
                return (
                  <View style={styles.mediaRow}>
                    {vids.map((u, idx) => (
                      <TouchableOpacity
                        key={`v_${idx}`}
                        style={styles.mediaChip}
                        onPress={() => openMediaUrl(u)}
                      >
                        <Text style={styles.mediaChipText}>
                          ▶{' '}
                          {vids.length > 1
                            ? `Watch Video ${idx + 1}`
                            : 'Watch Video'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    {auds.map((u, idx) => (
                      <TouchableOpacity
                        key={`a_${idx}`}
                        style={styles.mediaChip}
                        onPress={() => openMediaUrl(u)}
                      >
                        <Text style={styles.mediaChipText}>
                          🔊{' '}
                          {auds.length > 1
                            ? `Listen Audio ${idx + 1}`
                            : 'Listen Audio'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                );
              })()}

              {detailItem ? (
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryLine}>
                    Total Target: {formatRupees(detailItem.targetAmount)}
                  </Text>
                  <Text style={styles.summaryLine}>
                    Collected: {formatRupees(detailItem.collectedAmount)}
                  </Text>
                  <Text style={[styles.summaryLine, styles.summaryRemaining]}>
                    Remaining: {formatRupees(detailItem.remainingAmount)}
                  </Text>
                </View>
              ) : null}

              {detailItem && detailItem.status === 'ONGOING' ? (
                <View style={styles.payBox}>
                  <Text style={styles.payHeading}>Choose Contribution</Text>
                  <View style={styles.payModeRow}>
                    <TouchableOpacity
                      style={[
                        styles.payModeBtn,
                        payMode === 'FULL' && styles.payModeBtnActive,
                      ]}
                      onPress={() => setPayMode('FULL')}
                    >
                      <Text
                        style={[
                          styles.payModeText,
                          payMode === 'FULL' && styles.payModeTextActive,
                        ]}
                      >
                        Donate full amount{'\n'}(
                        {formatRupees(detailItem.remainingAmount)})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.payModeBtn,
                        payMode === 'CUSTOM' && styles.payModeBtnActive,
                      ]}
                      onPress={() => {
                        setPayMode('CUSTOM');
                        scrollDetailToBottom();
                      }}
                    >
                      <Text
                        style={[
                          styles.payModeText,
                          payMode === 'CUSTOM' && styles.payModeTextActive,
                        ]}
                      >
                        Donate per your wish
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {payMode === 'CUSTOM' ? (
                    <TextInput
                      style={styles.amountInput}
                      value={customAmount}
                      onChangeText={setCustomAmount}
                      onFocus={scrollDetailToBottom}
                      keyboardType="numeric"
                      placeholder={`Enter amount (max ₹${Math.round(
                        detailItem.remainingAmount,
                      )})`}
                      placeholderTextColor={Colors.placeholder}
                    />
                  ) : null}

                  <TouchableOpacity
                    style={[styles.payNowBtn, paying && styles.payNowBusy]}
                    onPress={() => void handlePay()}
                    disabled={paying}
                  >
                    {paying ? (
                      <ActivityIndicator color={Colors.white} size="small" />
                    ) : (
                      <Text style={styles.payNowText}>
                        Proceed to Pay via Razorpay
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>

      {/* Public View Donors Modal */}
      <Modal
        visible={Boolean(donorsFor)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setDonorsFor(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { paddingBottom: sheetBottomPad }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={2}>
                Donors · {donorsFor?.templeName}
              </Text>
              <TouchableOpacity
                onPress={() => setDonorsFor(null)}
                style={styles.closeBtn}
              >
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            {donorsLoading ? (
              <ActivityIndicator
                color={Colors.templeGold}
                size="large"
                style={styles.loader}
              />
            ) : donors.length === 0 ? (
              <Text style={styles.emptyText}>No donors yet. Be the first!</Text>
            ) : (
              <ScrollView style={styles.modalScroll}>
                {donors.map(d => (
                  <View key={d.id} style={styles.donorRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.donorName}>{d.donorName}</Text>
                      {d.donorCity ? (
                        <Text style={styles.donorCity}>{d.donorCity}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.donorAmt}>
                      {formatRupees(d.amount)}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </ScreenLayout>
  );
};

export default TempleReclaimScreen;

const styles = StyleSheet.create({
  tabRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: Colors.templeGold,
    borderColor: Colors.templeGold,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  tabTextActive: {
    color: Colors.white,
  },
  loader: { marginTop: 32 },
  refreshIndicator: { marginTop: 10 },
  emptyBox: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 12,
  },
  errorText: {
    color: '#B42318',
    fontSize: 14,
    marginBottom: 10,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryText: { color: Colors.white, fontWeight: '700' },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  cardImage: {
    width: '100%',
    height: 160,
    borderRadius: 12,
    marginBottom: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusLive: { backgroundColor: '#FEF2F2' },
  statusDone: { backgroundColor: '#ECFDF3' },
  statusPillText: { fontSize: 11, fontWeight: '800' },
  statusLiveText: { color: '#B42318' },
  statusDoneText: { color: '#067647' },
  cardAddress: {
    marginTop: 4,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: '#F3E8D8',
    overflow: 'hidden',
    marginTop: 10,
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.leafGreen,
    borderRadius: 999,
  },
  moneyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  moneyCol: { flex: 1 },
  moneyLabel: { fontSize: 11, color: Colors.textSecondary, fontWeight: '600' },
  moneyValue: { fontSize: 14, fontWeight: '800', color: Colors.sacredBrown },
  collectedVal: { color: '#067647' },
  remainingVal: { color: '#B42318' },
  cardActions: {
    flexDirection: 'row',
    gap: 10,
  },
  detailsBtn: {
    flex: 1,
    backgroundColor: Colors.templeGold,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  detailsBtnText: { color: Colors.white, fontWeight: '800', fontSize: 13 },
  donorsBtn: {
    flex: 1,
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  donorsBtnText: { color: Colors.sacredBrown, fontWeight: '800', fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F5EDE0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: { fontSize: 15, fontWeight: '800', color: Colors.sacredBrown },
  modalScroll: { flexGrow: 0, flexShrink: 1 },
  locationBtn: {
    alignSelf: 'flex-start',
    marginTop: 2,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#E8F1FB',
    borderWidth: 1,
    borderColor: '#9BC1EA',
  },
  locationBtnText: { fontSize: 13, fontWeight: '800', color: '#1D5FA8' },
  fixedSheet: { height: '90%' },
  fixedSheetScroll: { flex: 1 },
  detailImage: {
    width: '100%',
    height: 190,
    borderRadius: 12,
    marginBottom: 10,
  },
  detailGallery: {
    marginBottom: 10,
  },
  detailGalleryContent: {
    gap: 10,
  },
  detailGalleryImage: {
    width: 240,
    height: 190,
    borderRadius: 12,
    backgroundColor: Colors.surface,
  },
  detailAddress: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  detailDesc: {
    fontSize: 14,
    lineHeight: 20,
    color: '#4A3B2C',
    marginBottom: 12,
  },
  mediaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  mediaChip: {
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: Colors.templeGold,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  mediaChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  summaryBox: {
    backgroundColor: '#FDF8F0',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginBottom: 14,
    gap: 4,
  },
  summaryLine: { fontSize: 13, fontWeight: '700', color: Colors.sacredBrown },
  summaryRemaining: { color: '#B42318', fontSize: 14 },
  payBox: {
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
    paddingTop: 12,
  },
  payHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 10,
  },
  payModeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  payModeBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payModeBtnActive: {
    borderColor: Colors.templeGold,
    backgroundColor: '#FFF7E6',
  },
  payModeText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  payModeTextActive: {
    color: '#8A4F08',
  },
  amountInput: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.sacredBrown,
    marginBottom: 10,
    backgroundColor: Colors.white,
  },
  payNowBtn: {
    backgroundColor: Colors.leafGreen,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  payNowBusy: { opacity: 0.65 },
  payNowText: { color: Colors.white, fontWeight: '800', fontSize: 14 },
  donorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E8D8',
    gap: 10,
  },
  donorName: { fontSize: 14, fontWeight: '700', color: Colors.sacredBrown },
  donorCity: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  donorAmt: { fontSize: 14, fontWeight: '800', color: '#067647' },
});
