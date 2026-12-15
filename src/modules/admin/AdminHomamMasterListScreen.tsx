import React, {useCallback, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import {pickAudioFile, pickFeedbackVideo} from '../../services/mediaPick';
import {pickCroppedPhoto} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';

type MasterDevotee = {
  userId: number;
  userCode: string;
  name: string;
  email: string;
  mobile: string;
  mobileNumber: string;
  cityName: string;
  gothram: string;
  nakshatram: string;
  firstPaidAt: string;
  lastPaidAt: string;
  paymentCount: number;
  lastAmount: number | null;
};

const formatDisplayDate = (raw?: string) => {
  if (!raw) {
    return '—';
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : String(raw).slice(0, 16);
  }
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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

/**
 * Admin More → Homam Master List.
 * One card per devotee who has ever paid for Nithya Homam (no duplicates).
 */
const AdminHomamMasterListScreen = () => {
  const [items, setItems] = useState<MasterDevotee[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});

  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [uploading, setUploading] = useState<'image' | 'video' | 'audio' | ''>(
    '',
  );

  const load = useCallback(async (opts?: {silent?: boolean}) => {
    if (!opts?.silent) {
      setLoading(true);
    }
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) {
        params.set('search', search.trim());
      }
      const res = await apiService.get(
        `/admin/homam-master-list?${params.toString()}`,
      );
      const rows = Array.isArray(res.data?.data?.users)
        ? res.data.data.users
        : [];
      setItems(
        rows.map((row: any) => ({
          userId: Number(row.userId),
          userCode: String(row.userCode || ''),
          name: String(row.name || 'Devotee'),
          email: String(row.email || ''),
          mobile: String(row.mobile || ''),
          mobileNumber: String(row.mobileNumber || ''),
          cityName: String(row.cityName || ''),
          gothram: String(row.gothram || ''),
          nakshatram: String(row.nakshatram || ''),
          firstPaidAt: String(row.firstPaidAt || ''),
          lastPaidAt: String(row.lastPaidAt || ''),
          paymentCount: Number(row.paymentCount) || 1,
          lastAmount:
            row.lastAmount != null && Number.isFinite(Number(row.lastAmount))
              ? Number(row.lastAmount)
              : null,
        })),
      );
    } catch (err) {
      setItems([]);
      setError(getApiError(err, 'Could not load Homam master list.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    void load({silent: true});
  };

  const selectedUserIds = useMemo(
    () =>
      items
        .filter(item => selectedIds[item.userId])
        .map(item => item.userId),
    [items, selectedIds],
  );

  const allSelected =
    items.length > 0 && items.every(item => selectedIds[item.userId]);

  const toggleSelectAll = () => {
    if (!items.length) {
      return;
    }
    const next: Record<number, boolean> = {};
    const val = !allSelected;
    items.forEach(item => {
      next[item.userId] = val;
    });
    setSelectedIds(next);
  };

  const toggleOne = (userId: number) => {
    setSelectedIds(prev => ({...prev, [userId]: !prev[userId]}));
  };

  const uploadMedia = async (kind: 'image' | 'video' | 'audio') => {
    try {
      const formData = new FormData();
      let endpoint = '';
      if (kind === 'image') {
        const picked = await pickCroppedPhoto({
          title: 'Homam photo',
          camera: 'Camera',
          gallery: 'Gallery',
          cancel: 'Cancel',
        });
        if (!picked?.uri) {
          return;
        }
        setUploading('image');
        formData.append('image', {
          uri: picked.uri,
          type: picked.type || 'image/jpeg',
          name: picked.fileName || 'homam.jpg',
        } as any);
        endpoint = '/admin/notifications/upload-image';
      } else if (kind === 'video') {
        const picked = await pickFeedbackVideo();
        if (!picked?.uri) {
          return;
        }
        setUploading('video');
        formData.append('video', {
          uri: picked.uri,
          type: picked.type || 'video/mp4',
          name: picked.fileName || 'homam.mp4',
        } as any);
        endpoint = '/admin/notifications/upload-video';
      } else {
        const picked = await pickAudioFile();
        if (!picked?.uri) {
          return;
        }
        setUploading('audio');
        formData.append('audio', {
          uri: picked.uri,
          type: picked.type || 'audio/mpeg',
          name: picked.fileName || 'homam.mp3',
        } as any);
        endpoint = '/admin/notifications/upload-audio';
      }
      const response = await apiService.post(endpoint, formData);
      const data = response.data?.data || {};
      const uploaded = String(
        (kind === 'image'
          ? data.imageUrl
          : kind === 'video'
            ? data.videoUrl
            : data.audioUrl) ||
          data.path ||
          '',
      );
      if (!uploaded) {
        throw new Error('Upload returned no file URL');
      }
      if (kind === 'image') {
        setImageUrl(uploaded);
      } else if (kind === 'video') {
        setVideoUrl(uploaded);
      } else {
        setAudioUrl(uploaded);
      }
    } catch (err: any) {
      Alert.alert(
        'Upload failed',
        getApiError(err, 'Could not upload the file.'),
      );
    } finally {
      setUploading('');
    }
  };

  const sendBroadcast = async () => {
    if (!selectedUserIds.length) {
      Alert.alert('Select Devotees', 'Select at least one devotee.');
      return;
    }
    const cleanMsg = broadcastMessage.trim();
    if (!cleanMsg) {
      Alert.alert('Message Required', 'Enter a message to send.');
      return;
    }
    setBroadcasting(true);
    try {
      const response = await apiService.post('/admin/seva-donations/notify', {
        sevaType: 'HOMAM_MASTER',
        userIds: selectedUserIds,
        title: broadcastTitle.trim() || 'Nithya Homam Blessing 🙏',
        message: cleanMsg,
        imageUrl: imageUrl || undefined,
        videoUrl: videoUrl || undefined,
        audioUrl: audioUrl || undefined,
        linkUrl: linkUrl.trim()
          ? /^https?:\/\//i.test(linkUrl.trim())
            ? linkUrl.trim()
            : `https://${linkUrl.trim()}`
          : undefined,
        linkLabel: linkUrl.trim() ? linkLabel.trim() || undefined : undefined,
        schedule: 'Now',
      });
      Alert.alert(
        'Message Sent 🙏',
        response.data?.message ||
          `Sent to ${selectedUserIds.length} devotee(s).`,
      );
      setBroadcastMessage('');
      setImageUrl('');
      setVideoUrl('');
      setAudioUrl('');
      setLinkUrl('');
      setLinkLabel('');
      setSelectedIds({});
    } catch (err) {
      Alert.alert('Send Failed', getApiError(err, 'Could not send message.'));
    } finally {
      setBroadcasting(false);
    }
  };

  return (
    <AdminScreenLayout
      title="Homam Master List"
      tab="AdminMore"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }>
      <Text style={styles.title}>Homam Master List</Text>
      <Text style={styles.subtitle}>
        Unique devotees who paid for Nithya Homam (no duplicates). New payers
        are added once; later months stay on this list without a second card.
      </Text>

      <TextInput
        style={styles.search}
        value={search}
        onChangeText={setSearch}
        onSubmitEditing={() => void load()}
        placeholder="Search by name, phone, email, user code…"
        placeholderTextColor={Colors.placeholder}
        returnKeyType="search"
        autoCorrect={false}
      />
      <TouchableOpacity
        style={styles.searchBtn}
        onPress={() => void load()}
        activeOpacity={0.85}>
        <Text style={styles.searchBtnText}>Search</Text>
      </TouchableOpacity>

      <View style={styles.toolbar}>
        <Text style={styles.countText}>{items.length} devotee(s)</Text>
        <TouchableOpacity
          style={styles.selectAllBtn}
          onPress={toggleSelectAll}
          disabled={!items.length}
          activeOpacity={0.8}>
          <Text style={styles.selectAllText}>
            {allSelected ? 'Clear all' : 'Select all'}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={{marginTop: 24}} />
      ) : null}
      {error ? (
        <TouchableOpacity onPress={() => void load()}>
          <Text style={styles.errorText}>{error} · Tap to retry</Text>
        </TouchableOpacity>
      ) : null}
      {!loading && !error && items.length === 0 ? (
        <Text style={styles.empty}>No Homam payers found yet.</Text>
      ) : null}

      {items.map(item => {
        const checked = Boolean(selectedIds[item.userId]);
        const phone = String(item.mobileNumber || '').trim();
        return (
          <View key={item.userId} style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <TouchableOpacity
                style={styles.cardCheckHit}
                onPress={() => toggleOne(item.userId)}
                activeOpacity={0.7}>
                <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                  {checked ? <Text style={styles.checkMark}>✓</Text> : null}
                </View>
              </TouchableOpacity>
              <View style={styles.nameCol}>
                <Text selectable style={styles.devoteeName}>
                  {item.name}
                </Text>
                <Text selectable style={styles.metaText}>
                  User ID: {item.userId}
                  {item.userCode ? ` · ${item.userCode}` : ''}
                </Text>
                <Text selectable style={styles.metaText}>
                  First paid: {formatDisplayDate(item.firstPaidAt)}
                </Text>
                <Text selectable style={styles.metaText}>
                  Last paid: {formatDisplayDate(item.lastPaidAt)} ·{' '}
                  {item.paymentCount} payment(s)
                </Text>
              </View>
              {item.lastAmount != null ? (
                <View style={styles.amountBadge}>
                  <Text style={styles.amountText}>₹{item.lastAmount}</Text>
                </View>
              ) : null}
            </View>

            {item.email ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Email:</Text>
                <Text selectable style={styles.detailValue}>
                  {item.email}
                </Text>
              </View>
            ) : null}
            {item.cityName ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>City:</Text>
                <Text selectable style={styles.detailValue}>
                  {item.cityName}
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
            {item.nakshatram ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Nakshatram:</Text>
                <Text selectable style={styles.detailValue}>
                  {item.nakshatram}
                </Text>
              </View>
            ) : null}

            <View style={styles.contactRow}>
              <View style={styles.phoneCol}>
                <Text style={styles.phoneLabel}>Phone:</Text>
                <Text selectable style={styles.phoneNumber}>
                  {item.mobile || '—'}
                </Text>
              </View>
              {phone ? (
                <View style={styles.actionButtonsRow}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.callBtn]}
                    onPress={() => handleCall(phone)}
                    activeOpacity={0.75}>
                    <Text style={styles.actionBtnIcon}>📞</Text>
                    <Text style={styles.actionBtnText}>Call</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.whatsappBtn]}
                    onPress={() => handleWhatsApp(phone)}
                    activeOpacity={0.75}>
                    <Text style={styles.actionBtnIcon}>💬</Text>
                    <Text style={styles.actionBtnText}>Msg</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}

      {!loading && items.length > 0 ? (
        <View style={styles.broadcastCard}>
          <Text style={styles.broadcastTitle}>Send Message to Devotees</Text>
          <Text style={styles.broadcastSubtitle}>
            Message selected master-list devotees (push + optional media).
          </Text>

          <Text style={styles.inputLabel}>Notification Title</Text>
          <TextInput
            style={styles.input}
            value={broadcastTitle}
            onChangeText={setBroadcastTitle}
            placeholder="Nithya Homam Blessing 🙏"
            placeholderTextColor={Colors.placeholder}
          />

          <Text style={[styles.inputLabel, styles.inputLabelSpaced]}>
            Message
          </Text>
          <TextInput
            style={[styles.input, styles.inputMultiline]}
            value={broadcastMessage}
            onChangeText={setBroadcastMessage}
            placeholder="Write homam update or blessings…"
            placeholderTextColor={Colors.placeholder}
            multiline
            textAlignVertical="top"
          />

          <Text style={[styles.inputLabel, styles.inputLabelSpaced]}>
            Photo, Video, Audio & Link (optional)
          </Text>
          {imageUrl ? (
            <Image
              source={{uri: resolveMediaUrl(imageUrl) || undefined}}
              style={styles.imagePreview}
              resizeMode="cover"
            />
          ) : null}
          <View style={styles.mediaRow}>
            {(
              [
                ['image', '📷 Photo', imageUrl, setImageUrl],
                ['video', '🎬 Video', videoUrl, setVideoUrl],
                ['audio', '🎵 Audio', audioUrl, setAudioUrl],
              ] as const
            ).map(([kind, label, value, setValue]) => (
              <View key={kind} style={styles.mediaItem}>
                <TouchableOpacity
                  style={[styles.mediaBtn, value ? styles.mediaBtnDone : null]}
                  disabled={uploading !== '' || broadcasting}
                  onPress={() => void uploadMedia(kind)}
                  activeOpacity={0.8}>
                  {uploading === kind ? (
                    <ActivityIndicator size="small" color={Colors.sacredBrown} />
                  ) : (
                    <Text style={styles.mediaBtnText}>
                      {value ? `${label} ✓` : label}
                    </Text>
                  )}
                </TouchableOpacity>
                {value ? (
                  <TouchableOpacity
                    onPress={() => setValue('')}
                    disabled={broadcasting}>
                    <Text style={styles.mediaRemove}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={linkLabel}
            onChangeText={setLinkLabel}
            maxLength={60}
            placeholder="Link name, e.g. Watch video (optional)"
            placeholderTextColor={Colors.placeholder}
          />
          <TextInput
            style={styles.input}
            value={linkUrl}
            onChangeText={setLinkUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="Link, e.g. https://example.com (optional)"
            placeholderTextColor={Colors.placeholder}
          />

          <Text style={styles.countHint}>
            Ready to send to {selectedUserIds.length} of {items.length} selected
          </Text>
          <TouchableOpacity
            style={[
              styles.sendBtn,
              (broadcasting ||
                uploading !== '' ||
                !selectedUserIds.length) &&
                styles.sendBtnDisabled,
            ]}
            disabled={
              broadcasting || uploading !== '' || !selectedUserIds.length
            }
            onPress={() => void sendBroadcast()}
            activeOpacity={0.85}>
            {broadcasting ? (
              <ActivityIndicator color={Colors.white} size="small" />
            ) : (
              <Text style={styles.sendBtnText}>
                SEND TO SELECTED ({selectedUserIds.length})
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}
    </AdminScreenLayout>
  );
};

export default AdminHomamMasterListScreen;

const styles = StyleSheet.create({
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  subtitle: {
    marginTop: 6,
    marginBottom: 14,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  search: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.white,
    color: Colors.sacredBrown,
    fontWeight: '600',
  },
  searchBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: Colors.sacredBrown,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  searchBtnText: {color: Colors.white, fontWeight: '800'},
  toolbar: {
    marginTop: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countText: {fontWeight: '700', color: Colors.leafGreen},
  selectAllBtn: {
    borderWidth: 1,
    borderColor: Colors.sacredBrown,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  selectAllText: {fontWeight: '800', color: Colors.sacredBrown, fontSize: 13},
  errorText: {color: Colors.error, marginTop: 12, fontWeight: '700'},
  empty: {marginTop: 20, color: Colors.textSecondary, textAlign: 'center'},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 10,
  },
  cardHeaderRow: {flexDirection: 'row', alignItems: 'flex-start'},
  cardCheckHit: {paddingRight: 10, paddingTop: 2},
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {backgroundColor: Colors.sacredBrown},
  checkMark: {color: Colors.white, fontWeight: '800', fontSize: 12},
  nameCol: {flex: 1, paddingRight: 8},
  devoteeName: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  metaText: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  amountBadge: {
    backgroundColor: '#FFF4E5',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  amountText: {fontWeight: '800', color: Colors.sacredBrown},
  detailRow: {
    flexDirection: 'row',
    marginTop: 8,
    flexWrap: 'wrap',
  },
  detailLabel: {
    fontWeight: '700',
    color: Colors.leafGreen,
    marginRight: 6,
    fontSize: 13,
  },
  detailValue: {flex: 1, color: Colors.sacredBrown, fontWeight: '600'},
  contactRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  phoneCol: {flex: 1},
  phoneLabel: {fontSize: 12, fontWeight: '700', color: Colors.leafGreen},
  phoneNumber: {fontWeight: '800', color: Colors.sacredBrown, marginTop: 2},
  actionButtonsRow: {flexDirection: 'row', gap: 8},
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
  },
  callBtn: {backgroundColor: '#E8F5E9'},
  whatsappBtn: {backgroundColor: '#E3F2FD'},
  actionBtnIcon: {fontSize: 12},
  actionBtnText: {fontWeight: '800', fontSize: 12, color: Colors.sacredBrown},
  broadcastCard: {
    marginTop: 8,
    marginBottom: 28,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  broadcastTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  broadcastSubtitle: {
    marginTop: 4,
    marginBottom: 12,
    color: Colors.textSecondary,
    fontSize: 13,
  },
  inputLabel: {
    fontWeight: '700',
    color: Colors.leafGreen,
    fontSize: 13,
    marginBottom: 6,
  },
  inputLabelSpaced: {marginTop: 12},
  input: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.sacredBrown,
    backgroundColor: '#FFFaf3',
  },
  inputMultiline: {minHeight: 100, textAlignVertical: 'top'},
  imagePreview: {
    width: '100%',
    height: 140,
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: Colors.cream,
  },
  mediaRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8},
  mediaItem: {alignItems: 'center'},
  mediaBtn: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Colors.cream,
  },
  mediaBtnDone: {borderColor: Colors.leafGreen, backgroundColor: '#E8F5E9'},
  mediaBtnText: {fontWeight: '700', color: Colors.sacredBrown, fontSize: 12},
  mediaRemove: {
    marginTop: 4,
    color: Colors.error,
    fontWeight: '700',
    fontSize: 11,
  },
  countHint: {
    marginTop: 12,
    marginBottom: 8,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  sendBtn: {
    backgroundColor: Colors.sacredBrown,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  sendBtnDisabled: {opacity: 0.45},
  sendBtnText: {color: Colors.white, fontWeight: '800'},
});
