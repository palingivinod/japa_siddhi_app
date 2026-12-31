import React, {useCallback, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';

type BlockedCard = {
  id: string;
  userId: number;
  userCode: string;
  name: string;
  email: string;
  mobile: string;
  orderName: string;
  orderId: string;
  blocked: boolean;
};

type SearchUser = {
  id: number;
  userCode?: string;
  name?: string;
  email?: string;
  mobile?: string;
  mobileNumber?: string;
};

const copyText = (text?: string, label = 'Detail') => {
  const value = String(text || '').trim();
  if (!value) {
    return;
  }
  Clipboard.setString(value);
  if (Platform.OS === 'android') {
    ToastAndroid.show(`${label} copied`, ToastAndroid.SHORT);
  } else {
    Alert.alert('Copied', `${label} copied`);
  }
};

const handleCall = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  const clean = value.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Could not open phone dialer', 'Unable to open phone dialer.');
  });
};

const handleMessage = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  const clean = value.replace(/[^\d+]/g, '');
  Linking.openURL(`sms:${clean}`).catch(() => {
    Alert.alert('Could not open messages', 'Unable to open messages.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  let clean = value.replace(/\D/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('Could not open WhatsApp', 'Unable to open WhatsApp.');
  });
};

const AdminOrderBlockedUsersScreen = () => {
  const [cards, setCards] = useState<BlockedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchUser[]>([]);
  const [savingId, setSavingId] = useState<string | number | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<BlockedCard | null>(null);
  const [pendingUser, setPendingUser] = useState<SearchUser | null>(null);
  const [orderName, setOrderName] = useState('');
  const [orderId, setOrderId] = useState('');
  const [blockedOn, setBlockedOn] = useState(true);

  const loadCards = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/order-blocked-users');
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      setCards(rows);
    } catch (err: any) {
      setError(getApiError(err, 'Unable to load order blocked users.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCards();
    }, [loadCards]),
  );

  const alreadyBlockedIds = useMemo(
    () => new Set(cards.map(card => Number(card.userId))),
    [cards],
  );

  const runSearch = async () => {
    const q = search.trim();
    if (q.length < 2) {
      Alert.alert('Search text required', 'Enter at least 2 characters to search.');
      return;
    }
    setSearching(true);
    try {
      const response = await apiService.get('/admin/user-lookup', {
        params: {q},
      });
      const users = Array.isArray(response.data?.data?.users)
        ? response.data.data.users
        : [];
      setResults(
        users.map((u: any) => ({
          id: Number(u.id),
          userCode: String(u.userCode || u.user_code || ''),
          name: String(u.name || u.fullName || u.full_name || ''),
          email: String(u.email || ''),
          mobile: String(u.mobile || u.mobileNumber || u.mobile_number || ''),
          mobileNumber: String(u.mobileNumber || u.mobile_number || ''),
        })),
      );
    } catch (err: any) {
      Alert.alert('Search failed', getApiError(err, 'Unable to search users.'));
    } finally {
      setSearching(false);
    }
  };

  const openAddForUser = (user: SearchUser) => {
    if (alreadyBlockedIds.has(Number(user.id))) {
      Alert.alert('Already added', 'This user is already in Order Blocked Users.');
      return;
    }
    setPendingUser(user);
    setEditing(null);
    setOrderName('');
    setOrderId('');
    setBlockedOn(true);
    setEditorOpen(true);
  };

  const openEditCard = (card: BlockedCard) => {
    setPendingUser(null);
    setEditing(card);
    setOrderName(card.orderName || '');
    setOrderId(card.orderId || '');
    setBlockedOn(Boolean(card.blocked));
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditing(null);
    setPendingUser(null);
    setOrderName('');
    setOrderId('');
    setBlockedOn(true);
  };

  const saveEditor = async () => {
    const name = orderName.trim();
    const idText = orderId.trim();
    if (!name || !idText) {
      Alert.alert('Order details required', 'Please enter order name and order id.');
      return;
    }

    try {
      if (editing) {
        setSavingId(editing.id);
        await apiService.put(`/admin/order-blocked-users/${editing.id}`, {
          orderName: name,
          orderId: idText,
          blocked: blockedOn,
        });
      } else if (pendingUser) {
        setSavingId(pendingUser.id);
        await apiService.post('/admin/order-blocked-users', {
          userId: pendingUser.id,
          orderName: name,
          orderId: idText,
          blocked: blockedOn,
        });
      }
      closeEditor();
      await loadCards();
    } catch (err: any) {
      Alert.alert('Save failed', getApiError(err, 'Unable to save card.'));
    } finally {
      setSavingId(null);
    }
  };

  const toggleBlocked = async (card: BlockedCard, next: boolean) => {
    setSavingId(card.id);
    try {
      await apiService.put(`/admin/order-blocked-users/${card.id}`, {
        blocked: next,
        orderName: card.orderName,
        orderId: card.orderId,
      });
      setCards(prev =>
        prev.map(row =>
          row.id === card.id ? {...row, blocked: next} : row,
        ),
      );
    } catch (err: any) {
      Alert.alert('Update failed', getApiError(err, 'Unable to update block.'));
    } finally {
      setSavingId(null);
    }
  };

  const deleteCard = (card: BlockedCard) => {
    Alert.alert(
      'Delete card?',
      `Remove ${card.name || card.userCode || card.userId} from Order Blocked Users?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setSavingId(card.id);
            try {
              await apiService.delete(`/admin/order-blocked-users/${card.id}`);
              setCards(prev => prev.filter(row => row.id !== card.id));
            } catch (err: any) {
              Alert.alert(
                'Delete failed',
                getApiError(err, 'Unable to delete card.'),
              );
            } finally {
              setSavingId(null);
            }
          },
        },
      ],
    );
  };

  return (
    <AdminScreenLayout title="Order Blocked Users" tab="AdminOrders" showBack>
      <View style={styles.searchBox}>
        <Text style={styles.sectionTitle}>Search user</Text>
        <Text style={styles.hint}>
          Search by name, phone, UID, email, or user code — then Add.
        </Text>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Name / phone / UID / email"
            placeholderTextColor={Colors.textLight}
            autoCapitalize="none"
            returnKeyType="search"
            onSubmitEditing={runSearch}
          />
          <TouchableOpacity
            style={styles.searchBtn}
            onPress={runSearch}
            disabled={searching}>
            {searching ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.searchBtnText}>Search</Text>
            )}
          </TouchableOpacity>
        </View>

        {results.length > 0 ? (
          <View style={styles.resultsBox}>
            {results.map(user => {
              const added = alreadyBlockedIds.has(Number(user.id));
              return (
                <View key={String(user.id)} style={styles.resultRow}>
                  <View style={styles.resultCopy}>
                    <Text style={styles.resultName}>
                      {user.name || '—'} · UID {user.id}
                    </Text>
                    <Text style={styles.resultMeta}>
                      {[user.userCode, user.mobile || user.mobileNumber, user.email]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.addBtn, added && styles.addBtnDisabled]}
                    disabled={added || savingId === user.id}
                    onPress={() => openAddForUser(user)}>
                    <Text style={styles.addBtnText}>
                      {added ? 'Added' : 'Add'}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <Text style={styles.sectionTitle}>Blocked list</Text>
      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {!loading && !error && cards.length === 0 ? (
        <Text style={styles.empty}>No blocked users yet.</Text>
      ) : null}

      {cards.map(card => (
        <View key={card.id} style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={{flex: 1}}>
              <Text style={styles.cardName}>{card.name || '—'}</Text>
              <Text style={styles.cardMeta}>
                UID {card.userId}
                {card.userCode ? ` · ${card.userCode}` : ''}
              </Text>
              <Text style={styles.cardMeta}>{card.mobile || 'No phone'}</Text>
              <Text style={styles.orderLine}>
                Order: {card.orderName || '—'} ({card.orderId || '—'})
              </Text>
            </View>
            <View style={styles.toggleCol}>
              <Text style={styles.toggleLabel}>
                {card.blocked ? 'Blocked' : 'Unblocked'}
              </Text>
              <Switch
                value={card.blocked}
                onValueChange={next => toggleBlocked(card, next)}
                disabled={savingId === card.id}
                trackColor={{false: '#ccc', true: Colors.templeGold}}
                thumbColor="#fff"
              />
            </View>
          </View>

          <View style={styles.contactRow}>
            <TouchableOpacity
              style={[styles.contactBtn, styles.copyBtn]}
              onPress={() => copyText(card.mobile, 'Mobile')}>
              <Text style={styles.contactBtnText}>Copy</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.contactBtn, styles.phoneBtn]}
              onPress={() => handleCall(card.mobile)}>
              <Text style={styles.contactBtnText}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.contactBtn, styles.msgBtn]}
              onPress={() => handleMessage(card.mobile)}>
              <Text style={styles.contactBtnText}>Msg</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.contactBtn, styles.whatsappBtn]}
              onPress={() => handleWhatsApp(card.mobile)}>
              <Text style={styles.contactBtnText}>WhatsApp</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => openEditCard(card)}>
              <Text style={styles.editBtnText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => deleteCard(card)}
              disabled={savingId === card.id}>
              <Text style={styles.deleteBtnText}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}

      <Modal visible={editorOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editing ? 'Edit blocked user' : 'Add blocked user'}
            </Text>
            <Text style={styles.modalSub}>
              {editing
                ? `${editing.name || '—'} · UID ${editing.userId}`
                : pendingUser
                  ? `${pendingUser.name || '—'} · UID ${pendingUser.id}`
                  : ''}
            </Text>

            <Text style={styles.fieldLabel}>Order name</Text>
            <TextInput
              style={styles.fieldInput}
              value={orderName}
              onChangeText={setOrderName}
              placeholder="e.g. Siva Koti Books"
              placeholderTextColor={Colors.textLight}
            />

            <Text style={styles.fieldLabel}>Order id</Text>
            <TextInput
              style={styles.fieldInput}
              value={orderId}
              onChangeText={setOrderId}
              placeholder="e.g. SK123"
              placeholderTextColor={Colors.textLight}
              autoCapitalize="characters"
            />

            <View style={styles.modalToggleRow}>
              <Text style={styles.fieldLabel}>Order block</Text>
              <Switch
                value={blockedOn}
                onValueChange={setBlockedOn}
                trackColor={{false: '#ccc', true: Colors.templeGold}}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={closeEditor}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={saveEditor}
                disabled={savingId != null}>
                {savingId != null ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </AdminScreenLayout>
  );
};

const styles = StyleSheet.create({
  searchBox: {
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 6,
  },
  hint: {
    fontSize: 12,
    color: Colors.textLight,
    marginBottom: 10,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.border || '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    color: Colors.textPrimary,
    backgroundColor: '#fff',
  },
  searchBtn: {
    backgroundColor: Colors.templeGold,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minWidth: 84,
    alignItems: 'center',
  },
  searchBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  resultsBox: {
    marginTop: 10,
    gap: 8,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#eee',
    gap: 10,
  },
  resultCopy: {flex: 1},
  resultName: {
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  resultMeta: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.textLight,
  },
  addBtn: {
    backgroundColor: Colors.templeGold,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addBtnDisabled: {
    backgroundColor: '#bbb',
  },
  addBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  empty: {
    color: Colors.textLight,
    marginBottom: 12,
  },
  errorText: {
    color: '#b00020',
    marginBottom: 10,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#eee',
  },
  cardHeader: {
    flexDirection: 'row',
    gap: 10,
  },
  cardName: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  cardMeta: {
    marginTop: 2,
    fontSize: 13,
    color: Colors.textLight,
  },
  orderLine: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  toggleCol: {
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  toggleLabel: {
    fontSize: 11,
    color: Colors.textLight,
    marginBottom: 4,
  },
  contactRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  contactBtn: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  contactBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
  },
  copyBtn: {backgroundColor: '#607d8b'},
  phoneBtn: {backgroundColor: '#1976d2'},
  msgBtn: {backgroundColor: '#5e35b1'},
  whatsappBtn: {backgroundColor: '#25D366'},
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  editBtn: {
    flex: 1,
    backgroundColor: Colors.templeGold,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  editBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  deleteBtn: {
    flex: 1,
    backgroundColor: '#c62828',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  deleteBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  modalSub: {
    marginTop: 4,
    marginBottom: 12,
    color: Colors.textLight,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 6,
    marginTop: 8,
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    color: Colors.textPrimary,
  },
  modalToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  cancelBtn: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#ccc',
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  saveBtn: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: Colors.templeGold,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
});

export default AdminOrderBlockedUsersScreen;
