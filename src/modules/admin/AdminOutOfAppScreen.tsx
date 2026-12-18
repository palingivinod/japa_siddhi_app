import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Colors from '../../theme/colors';
import apiService, { getApiError } from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import DatePickerModal from '../common/DatePickerModal';
import { useKeyboardHeight } from '../../components/KeyboardSheetBackdrop';
import { matchesAdminSearch } from './adminSearch';

/**
 * Homam / Anna Santharpana "out of app" devotees.
 * Records the admin keeps by hand for people who do not use the app.
 * No notifications are sent from this screen.
 */
type OutOfAppType = 'HOMAM' | 'ANNADANAM' | 'TEMPLE_RECLAIM';

type OutOfAppDevotee = {
  id: number;
  name: string;
  phone: string;
  gothram: string;
  message: string;
  /** Optional prefer date (YYYY-MM-DD), Anna Santharpana only. */
  preferDate?: string;
  /** Optional amount in rupees, Temple Reclaim/Rejuvenate only. */
  amount?: string;
  /** Optional linked active temple request id, Temple Reclaim/Rejuvenate only. */
  templeRequestId?: number | null;
  createdAt?: string;
};

type ActiveTempleRequest = {
  id: number;
  templeName: string;
  location?: string;
  targetAmount?: number;
  collectedAmount?: number;
};

/** DD.MM.YYYY from YYYY-MM-DD. */
const formatPreferDate = (raw?: string) => {
  const match = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : '';
};

const pickedDateStamp = (selected: Date) => {
  const yyyy = selected.getFullYear();
  const mm = String(selected.getMonth() + 1).padStart(2, '0');
  const dd = String(selected.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const handleCall = (phone: string) => {
  const clean = phone.replace(/[^\d+]/g, '');
  if (!clean) {
    return;
  }
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Call Error', 'Unable to open phone dialer.');
  });
};

const handleWhatsApp = (phone: string) => {
  let clean = phone.replace(/[^\d]/g, '');
  if (!clean) {
    return;
  }
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('WhatsApp Error', 'Unable to open WhatsApp.');
  });
};

const formatAdded = (raw?: string) => {
  if (!raw) {
    return '';
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const AdminOutOfAppScreen = () => {
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const rawType = String(route.params?.type || 'HOMAM').toUpperCase();
  const type: OutOfAppType =
    rawType === 'ANNADANAM'
      ? 'ANNADANAM'
      : rawType === 'TEMPLE_RECLAIM'
      ? 'TEMPLE_RECLAIM'
      : 'HOMAM';
  const optionalAll = type === 'TEMPLE_RECLAIM';
  const screenTitle =
    route.params?.title ||
    (type === 'ANNADANAM'
      ? 'Anna Santharpana out of app'
      : type === 'TEMPLE_RECLAIM'
      ? 'Temple Reclaim/Rejuvenate out of app'
      : 'Homam out of app');

  const [items, setItems] = useState<OutOfAppDevotee[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [formVisible, setFormVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gothram, setGothram] = useState('');
  const [message, setMessage] = useState('');
  const [preferDate, setPreferDate] = useState('');
  const [amount, setAmount] = useState('');
  const [templeRequestId, setTempleRequestId] = useState<number | null>(null);
  const [templeDropdownOpen, setTempleDropdownOpen] = useState(false);
  const [activeRequests, setActiveRequests] = useState<ActiveTempleRequest[]>(
    [],
  );
  const [allRequestsMap, setAllRequestsMap] = useState<Record<number, string>>(
    {},
  );
  const keyboardHeight = useKeyboardHeight();
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [res, reqRes] = await Promise.all([
        apiService.get(`/admin/out-of-app?type=${encodeURIComponent(type)}`),
        type === 'TEMPLE_RECLAIM'
          ? apiService.get('/temple-reclaim').catch(() => null)
          : Promise.resolve(null),
      ]);
      setItems(res.data?.data?.items || []);
      if (type === 'TEMPLE_RECLAIM' && reqRes) {
        const list: any[] = reqRes.data?.data?.requests || [];
        const map: Record<number, string> = {};
        const ongoing: ActiveTempleRequest[] = [];
        list.forEach(r => {
          const rid = Number(r?.id || 0);
          const tname = String(r?.templeName || '').trim();
          if (rid > 0 && tname) {
            map[rid] = r?.location ? `${tname} (${r.location})` : tname;
            if (String(r?.status || '').toUpperCase() === 'ONGOING') {
              ongoing.push({
                id: rid,
                templeName: tname,
                location: String(r?.location || '').trim(),
                targetAmount: Number(r?.targetAmount || 0),
                collectedAmount: Number(r?.collectedAmount || 0),
              });
            }
          }
        });
        setAllRequestsMap(map);
        setActiveRequests(ongoing);
      }
    } catch (err) {
      setError(getApiError(err, 'Could not load devotees.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [type]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const filtered = useMemo(() => {
    // Ignores spaces, dashes and +91 / 91 in phone numbers.
    return items.filter(item =>
      matchesAdminSearch(
        search,
        [
          item.name,
          item.gothram,
          item.message,
          item.preferDate,
          formatPreferDate(item.preferDate),
        ],
        [item.phone],
      ),
    );
  }, [items, search]);

  const openAdd = () => {
    setEditingId(null);
    setName('');
    setPhone('');
    setGothram('');
    setMessage('');
    setPreferDate('');
    setAmount('');
    setTempleRequestId(null);
    setTempleDropdownOpen(false);
    setFormVisible(true);
  };

  const openEdit = (item: OutOfAppDevotee) => {
    setEditingId(item.id);
    setName(item.name);
    setPhone(item.phone);
    setGothram(item.gothram);
    setMessage(item.message);
    setPreferDate(item.preferDate || '');
    setAmount(item.amount || '');
    setTempleRequestId(item.templeRequestId ?? null);
    setTempleDropdownOpen(false);
    setFormVisible(true);
  };

  const closeForm = () => {
    if (!saving) {
      setFormVisible(false);
    }
  };

  const save = async () => {
    const cleanName = name.trim();
    const phoneDigits = phone.replace(/\D/g, '');
    if (!optionalAll && !cleanName) {
      Alert.alert('Name required', 'Enter the devotee name.');
      return;
    }
    if (!optionalAll && (phoneDigits.length < 10 || phoneDigits.length > 15)) {
      Alert.alert(
        'Phone number',
        'Enter a valid phone number (10 to 15 digits).',
      );
      return;
    }
    if (
      optionalAll &&
      phoneDigits.length > 0 &&
      (phoneDigits.length < 7 || phoneDigits.length > 15)
    ) {
      Alert.alert('Phone number', 'Enter a valid phone number.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        type,
        name: cleanName,
        phone: phone.trim(),
        gothram: gothram.trim(),
        message: message.trim(),
        // Optional. An empty value clears the date; never blocks saving.
        ...(type === 'ANNADANAM' ? { preferDate } : {}),
        ...(type === 'TEMPLE_RECLAIM'
          ? {
              amount: amount.trim(),
              templeRequestId: templeRequestId || null,
            }
          : {}),
      };
      if (editingId) {
        const res = await apiService.put(
          `/admin/out-of-app/${editingId}`,
          payload,
        );
        const updated: OutOfAppDevotee = res.data?.data?.item;
        setItems(prev =>
          prev.map(item => (item.id === editingId ? updated : item)),
        );
      } else {
        const res = await apiService.post('/admin/out-of-app', payload);
        const created: OutOfAppDevotee = res.data?.data?.item;
        setItems(prev => [created, ...prev]);
      }
      setFormVisible(false);
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save devotee.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (item: OutOfAppDevotee) => {
    Alert.alert(
      'Delete devotee',
      `Delete ${item.name}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiService.delete(`/admin/out-of-app/${item.id}`);
              setItems(prev => prev.filter(row => row.id !== item.id));
            } catch (err) {
              Alert.alert(
                'Delete failed',
                getApiError(err, 'Could not delete devotee.'),
              );
            }
          },
        },
      ],
    );
  };

  return (
    <AdminScreenLayout
      title={screenTitle}
      tab="AdminMore"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{screenTitle}</Text>
            <Text style={styles.subtitle}>
              Devotees who are not on the app. {items.length} saved.
            </Text>
          </View>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={openAdd}
            activeOpacity={0.85}
          >
            <Text style={styles.addBtnText}>＋ Add devotee</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search by name, phone (any format) or gothram..."
            placeholderTextColor={Colors.placeholder}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity
              onPress={() => setSearch('')}
              style={styles.clearBtn}
            >
              <Text style={styles.clearText}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={Colors.templeGold} size="large" />
          </View>
        ) : null}

        {error ? (
          <TouchableOpacity onPress={load} style={styles.errorBox}>
            <Text style={styles.errorText}>{error} Tap to retry.</Text>
          </TouchableOpacity>
        ) : null}

        {!loading && !error && filtered.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>
              {items.length === 0 ? 'No devotees yet' : 'No matches'}
            </Text>
            <Text style={styles.emptySub}>
              {items.length === 0
                ? 'Tap "Add devotee" to save the first one.'
                : 'Try a different name, phone or gothram.'}
            </Text>
          </View>
        ) : null}

        {filtered.map(item => (
          <View key={item.id} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text selectable style={styles.name}>
                {item.name}
              </Text>
              {formatAdded(item.createdAt) ? (
                <Text style={styles.added}>
                  Added {formatAdded(item.createdAt)}
                </Text>
              ) : null}
            </View>

            {type === 'ANNADANAM' ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Prefer Date:</Text>
                <View style={styles.preferBadge}>
                  <Text selectable style={styles.preferBadgeText}>
                    📅 {formatPreferDate(item.preferDate) || 'Not specified'}
                  </Text>
                </View>
              </View>
            ) : null}

            {type === 'TEMPLE_RECLAIM' && item.templeRequestId ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Temple:</Text>
                <Text selectable style={styles.detailValue}>
                  {allRequestsMap[item.templeRequestId] ||
                    `Request #${item.templeRequestId}`}
                </Text>
              </View>
            ) : null}

            {type === 'TEMPLE_RECLAIM' && item.amount ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Amount:</Text>
                <Text selectable style={styles.detailValue}>
                  ₹
                  {Math.round(Number(item.amount) || 0).toLocaleString('en-IN')}
                </Text>
              </View>
            ) : null}

            {item.gothram ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Gothram:</Text>
                <Text selectable style={styles.detailValue}>
                  {item.gothram}
                </Text>
              </View>
            ) : null}

            {item.message ? (
              <View style={styles.messageBox}>
                <Text style={styles.messageLabel}>Message:</Text>
                <Text selectable style={styles.messageText}>
                  {item.message}
                </Text>
              </View>
            ) : null}

            <View style={styles.contactRow}>
              <View style={styles.phoneCol}>
                <Text style={styles.phoneLabel}>Phone:</Text>
                <Text selectable style={styles.phoneNumber}>
                  {item.phone}
                </Text>
              </View>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.callBtn]}
                  onPress={() => handleCall(item.phone)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.actionIcon}>📞</Text>
                  <Text style={styles.actionText}>Call</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.whatsappBtn]}
                  onPress={() => handleWhatsApp(item.phone)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.actionIcon}>💬</Text>
                  <Text style={styles.actionText}>WhatsApp</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.editBtn]}
                  onPress={() => openEdit(item)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.actionIcon}>✏️</Text>
                  <Text style={styles.actionText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.deleteBtn]}
                  onPress={() => confirmDelete(item)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.actionIcon}>🗑️</Text>
                  <Text style={styles.actionText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ))}
      </View>

      <Modal
        visible={formVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeForm}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { paddingBottom: 12 + Math.max(0, insets.bottom) },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit devotee' : 'Add devotee'}
              </Text>
              <TouchableOpacity onPress={closeForm} style={styles.modalClose}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={{ paddingBottom: 8 + keyboardHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.inputLabel}>
                {optionalAll ? 'Name (optional)' : 'Name *'}
              </Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="Devotee name"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>
                {optionalAll ? 'Phone number (optional)' : 'Phone number *'}
              </Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="10-digit mobile number"
                placeholderTextColor={Colors.placeholder}
                keyboardType="phone-pad"
              />

              <Text style={styles.inputLabel}>Gothram</Text>
              <TextInput
                style={styles.input}
                value={gothram}
                onChangeText={setGothram}
                placeholder="Gothram (optional)"
                placeholderTextColor={Colors.placeholder}
              />

              {type === 'TEMPLE_RECLAIM' ? (
                <>
                  <Text style={styles.inputLabel}>
                    Active Temple Request (optional)
                  </Text>
                  <View style={styles.dateRow}>
                    <TouchableOpacity
                      style={styles.dateField}
                      onPress={() => setTempleDropdownOpen(prev => !prev)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.dateFieldText,
                          !templeRequestId && styles.dateFieldPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {templeRequestId
                          ? allRequestsMap[templeRequestId] ||
                            `Request #${templeRequestId}`
                          : 'Tap to select active temple request'}
                      </Text>
                      <Text style={styles.dropdownChevron}>
                        {templeDropdownOpen ? '▴' : '▾'}
                      </Text>
                    </TouchableOpacity>
                    {templeRequestId ? (
                      <TouchableOpacity
                        style={styles.dateClear}
                        onPress={() => {
                          setTempleRequestId(null);
                          setTempleDropdownOpen(false);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.dateClearText}>✕</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {templeDropdownOpen ? (
                    <View style={styles.dropdownList}>
                      {activeRequests.length === 0 ? (
                        <Text style={styles.dropdownEmpty}>
                          No active temple requests found.
                        </Text>
                      ) : (
                        activeRequests.map(reqItem => {
                          const selected = templeRequestId === reqItem.id;
                          const rem = Math.max(
                            0,
                            Math.round(
                              (reqItem.targetAmount || 0) -
                                (reqItem.collectedAmount || 0),
                            ),
                          );
                          return (
                            <TouchableOpacity
                              key={reqItem.id}
                              style={[
                                styles.dropdownItem,
                                selected && styles.dropdownItemSelected,
                              ]}
                              onPress={() => {
                                setTempleRequestId(reqItem.id);
                                setTempleDropdownOpen(false);
                              }}
                              activeOpacity={0.75}
                            >
                              <Text
                                style={[
                                  styles.dropdownItemTitle,
                                  selected && styles.dropdownItemTitleSelected,
                                ]}
                                numberOfLines={1}
                              >
                                {reqItem.templeName}
                                {reqItem.location
                                  ? ` (${reqItem.location})`
                                  : ''}
                              </Text>
                              <Text style={styles.dropdownItemSub}>
                                Remaining: ₹{rem.toLocaleString('en-IN')}
                              </Text>
                            </TouchableOpacity>
                          );
                        })
                      )}
                    </View>
                  ) : null}

                  <Text style={styles.inputLabel}>Amount (₹, optional)</Text>
                  <TextInput
                    style={styles.input}
                    value={amount}
                    onChangeText={text =>
                      setAmount(text.replace(/[^\d.]/g, ''))
                    }
                    placeholder="e.g. 5000"
                    placeholderTextColor={Colors.placeholder}
                    keyboardType="numeric"
                  />
                </>
              ) : null}

              {type === 'ANNADANAM' ? (
                <>
                  <Text style={styles.inputLabel}>Prefer date (optional)</Text>
                  <View style={styles.dateRow}>
                    <TouchableOpacity
                      style={styles.dateField}
                      onPress={() => setShowDatePicker(true)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.dateFieldText,
                          !preferDate && styles.dateFieldPlaceholder,
                        ]}
                      >
                        📅{' '}
                        {formatPreferDate(preferDate) || 'Tap to select date'}
                      </Text>
                    </TouchableOpacity>
                    {preferDate ? (
                      <TouchableOpacity
                        style={styles.dateClear}
                        onPress={() => setPreferDate('')}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.dateClearText}>✕</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </>
              ) : null}

              <Text style={styles.inputLabel}>Message</Text>
              <TextInput
                style={[styles.input, styles.inputMultiline]}
                value={message}
                onChangeText={setMessage}
                placeholder="Note or message (optional, saved only, not sent)"
                placeholderTextColor={Colors.placeholder}
                multiline
                textAlignVertical="top"
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={closeForm}
                  disabled={saving}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, saving && styles.saveBtnBusy]}
                  onPress={save}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={Colors.white} size="small" />
                  ) : (
                    <Text style={styles.saveText}>Save</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <DatePickerModal
        visible={showDatePicker}
        value={
          preferDate && !Number.isNaN(new Date(preferDate).getTime())
            ? new Date(preferDate)
            : new Date()
        }
        onCancel={() => setShowDatePicker(false)}
        onConfirm={selected => {
          setShowDatePicker(false);
          setPreferDate(pickedDateStamp(selected));
        }}
      />
    </AdminScreenLayout>
  );
};

export default AdminOutOfAppScreen;

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  subtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  addBtn: {
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  addBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    height: 42,
    fontSize: 13,
    color: Colors.sacredBrown,
  },
  clearBtn: {
    padding: 6,
  },
  clearText: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 30,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    padding: 12,
    borderRadius: 10,
    marginBottom: 12,
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 36,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  emptySub: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
    textAlign: 'center',
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    elevation: 2,
  },
  cardHeader: {
    marginBottom: 8,
  },
  name: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  added: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    flex: 1,
  },
  messageBox: {
    backgroundColor: '#FAF8F5',
    borderRadius: 8,
    padding: 9,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#ECE6DF',
  },
  messageLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  messageText: {
    fontSize: 13,
    color: Colors.sacredBrown,
    lineHeight: 18,
  },
  contactRow: {
    backgroundColor: '#FAF8F5',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
    gap: 8,
  },
  phoneCol: {
    marginBottom: 2,
  },
  phoneLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  phoneNumber: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  callBtn: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  whatsappBtn: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  editBtn: {
    backgroundColor: '#F3E8FF',
    borderColor: '#D8B4FE',
  },
  deleteBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  actionIcon: {
    fontSize: 13,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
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
    height: '90%',
  },
  modalScroll: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  modalClose: {
    padding: 6,
  },
  modalCloseText: {
    fontSize: 18,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
    fontWeight: '600',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateField: {
    flex: 1,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  dateFieldText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.sacredBrown,
  },
  dateFieldPlaceholder: {
    color: Colors.placeholder,
  },
  dateClear: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dateClearText: {
    fontSize: 16,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  preferBadge: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  preferBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
  },
  inputMultiline: {
    minHeight: 90,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.textSecondary,
  },
  saveBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: Colors.templeGold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnBusy: {
    opacity: 0.6,
  },
  saveText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.white,
  },
  dropdownChevron: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginLeft: 8,
  },
  dropdownList: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    backgroundColor: Colors.white,
    overflow: 'hidden',
  },
  dropdownEmpty: {
    padding: 12,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  dropdownItem: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  dropdownItemSelected: {
    backgroundColor: '#FEF3C7',
  },
  dropdownItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  dropdownItemTitleSelected: {
    color: '#B45309',
  },
  dropdownItemSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
});
