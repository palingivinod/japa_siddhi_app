import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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

import Colors from '../../theme/colors';
import apiService, { getApiError } from '../../services/apiService';
import { resolveMediaUrl } from '../../services/profilePhoto';
import {
  pickAudioFiles,
  pickGalleryPhotos,
  pickGalleryVideos,
} from '../../services/mediaPick';
import AdminScreenLayout from './AdminScreenLayout';
import KeyboardSheetBackdrop, {
  useKeyboardHeight,
} from '../../components/KeyboardSheetBackdrop';
import { useSheetBottomPad } from '../../utils/safeArea';
import { openLocation } from '../../utils/openLocation';
import { TempleReclaimItem } from '../templeReclaim/TempleReclaimScreen';

type AdminDonor = {
  id: number;
  userId: number | null;
  donorName: string;
  donorCity: string;
  donorPhone: string;
  amount: number;
  createdAt?: string;
};

const formatRupees = (val: number) =>
  `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;

const handleCall = (phone: string) => {
  const clean = phone.replace(/[^\d+]/g, '');
  if (!clean) {
    return;
  }
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Could not open phone dialer', 'Unable to open phone dialer.');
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
    Alert.alert('Could not open WhatsApp', 'Unable to open WhatsApp.');
  });
};

const AdminTempleReclaimScreen = () => {
  const route = useRoute<any>();
  const mode: 'ADD' | 'HISTORY' =
    String(route.params?.mode || 'HISTORY').toUpperCase() === 'ADD'
      ? 'ADD'
      : 'HISTORY';
  const screenTitle =
    route.params?.title ||
    (mode === 'ADD'
      ? 'Temple Reclaim/Rejuvenate'
      : 'Temple Reclaim/Rejuvenate History');

  const sheetBottomPad = useSheetBottomPad(18);
  const keyboardHeight = useKeyboardHeight();
  const [tab, setTab] = useState<'ONGOING' | 'COMPLETED'>('ONGOING');
  const [ongoing, setOngoing] = useState<TempleReclaimItem[]>([]);
  const [completed, setCompleted] = useState<TempleReclaimItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Add / Edit form state
  const [formVisible, setFormVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [templeName, setTempleName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrls, setVideoUrls] = useState<string[]>([]);
  const [audioUrls, setAudioUrls] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [saving, setSaving] = useState(false);

  // Donors modal state
  const [donorsFor, setDonorsFor] = useState<TempleReclaimItem | null>(null);
  const [donors, setDonors] = useState<AdminDonor[]>([]);
  const [donorsLoading, setDonorsLoading] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const donorsScrollRef = useRef<ScrollView>(null);

  // Reply / Message modal state
  const [replyVisible, setReplyVisible] = useState(false);
  const [replyTargetIds, setReplyTargetIds] = useState<number[]>([]);
  const [replyTargetLabel, setReplyTargetLabel] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyImageUrls, setReplyImageUrls] = useState<string[]>([]);
  const [replyVideoUrls, setReplyVideoUrls] = useState<string[]>([]);
  const [replyAudioUrls, setReplyAudioUrls] = useState<string[]>([]);
  const [replyUploadingImage, setReplyUploadingImage] = useState(false);
  const [replyUploadingVideo, setReplyUploadingVideo] = useState(false);
  const [replyUploadingAudio, setReplyUploadingAudio] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const res = await apiService.get('/temple-reclaim/admin/requests');
      const data = res.data?.data || {};
      setOngoing(Array.isArray(data.ongoing) ? data.ongoing : []);
      setCompleted(Array.isArray(data.completed) ? data.completed : []);
    } catch (err) {
      setError(getApiError(err, 'Unable to load temple requests.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openAdd = () => {
    setEditingId(null);
    setTempleName('');
    setDescription('');
    setAddress('');
    setLocation('');
    setTargetAmount('');
    setImageUrls([]);
    setVideoUrls([]);
    setAudioUrls([]);
    setFormVisible(true);
  };

  const openEdit = (item: TempleReclaimItem) => {
    setEditingId(item.id);
    setTempleName(item.templeName);
    setDescription(item.description);
    setAddress(item.address);
    setLocation(item.location || '');
    setTargetAmount(String(Math.round(item.targetAmount)));
    setImageUrls(
      item.imageUrls && item.imageUrls.length > 0
        ? item.imageUrls
        : item.imageUrl
        ? [item.imageUrl]
        : [],
    );
    setVideoUrls(
      item.videoUrls && item.videoUrls.length > 0
        ? item.videoUrls
        : item.videoUrl
        ? [item.videoUrl]
        : [],
    );
    setAudioUrls(
      item.audioUrls && item.audioUrls.length > 0
        ? item.audioUrls
        : item.audioUrl
        ? [item.audioUrl]
        : [],
    );
    setFormVisible(true);
  };

  const uploadMedia = async (
    endpoint: string,
    file: { uri: string; type?: string; name?: string },
    fieldName: string,
  ): Promise<string> => {
    const formData = new FormData();
    formData.append(fieldName, {
      uri: file.uri,
      type: file.type || 'application/octet-stream',
      name: file.name || `upload_${Date.now()}`,
    } as any);
    const res = await apiService.post(endpoint, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    const d = res.data?.data || {};
    return String(d.url || d.imageUrl || d.videoUrl || d.audioUrl || '').trim();
  };

  const handlePickImage = async () => {
    setUploadingImage(true);
    try {
      const pickedList = await pickGalleryPhotos(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-image',
          {
            uri: picked.uri,
            type: picked.type || 'image/jpeg',
            name: picked.fileName || `temple_${Date.now()}_${i}.jpg`,
          },
          'image',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setImageUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload image', getApiError(err, 'Failed to upload image.'));
    } finally {
      setUploadingImage(false);
    }
  };

  const handlePickVideo = async () => {
    setUploadingVideo(true);
    try {
      const pickedList = await pickGalleryVideos(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-video',
          {
            uri: picked.uri,
            type: picked.type || 'video/mp4',
            name: picked.fileName || `temple_${Date.now()}_${i}.mp4`,
          },
          'video',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setVideoUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload video', getApiError(err, 'Failed to upload video.'));
    } finally {
      setUploadingVideo(false);
    }
  };

  const handlePickAudio = async () => {
    setUploadingAudio(true);
    try {
      const pickedList = await pickAudioFiles(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-audio',
          {
            uri: picked.uri,
            type: picked.type || 'audio/mpeg',
            name: picked.fileName || `temple_${Date.now()}_${i}.mp3`,
          },
          'audio',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setAudioUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload audio', getApiError(err, 'Failed to upload audio.'));
    } finally {
      setUploadingAudio(false);
    }
  };

  const saveForm = async () => {
    const cleanName = templeName.trim();
    const amt = Number(targetAmount.replace(/[^\d.]/g, ''));
    if (!cleanName) {
      Alert.alert('Temple name required', 'Please enter the temple name.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert('Invalid amount', 'Please enter a valid target amount.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        templeName: cleanName,
        description: description.trim(),
        address: address.trim(),
        location: location.trim(),
        targetAmount: amt,
        imageUrl: imageUrls[0] || '',
        videoUrl: videoUrls[0] || '',
        audioUrl: audioUrls[0] || '',
        imageUrls,
        videoUrls,
        audioUrls,
      };
      if (editingId) {
        await apiService.put(
          `/temple-reclaim/admin/requests/${editingId}`,
          payload,
        );
      } else {
        await apiService.post('/temple-reclaim/admin/requests', payload);
      }
      setFormVisible(false);
      await load();
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Unable to save request.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (item: TempleReclaimItem) => {
    Alert.alert(
      'Delete temple request?',
      `Delete "${item.templeName}" and its donor records?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiService.delete(
                `/temple-reclaim/admin/requests/${item.id}`,
              );
              await load();
            } catch (err) {
              Alert.alert(
                'Delete failed',
                getApiError(err, 'Unable to delete.'),
              );
            }
          },
        },
      ],
    );
  };

  const openDonors = async (item: TempleReclaimItem) => {
    setDonorsFor(item);
    setDonors([]);
    setSelectedUserIds([]);
    setDonorsLoading(true);
    try {
      const res = await apiService.get(
        `/temple-reclaim/admin/requests/${item.id}/donors`,
      );
      const list = res.data?.data?.donors;
      setDonors(Array.isArray(list) ? list : []);
    } catch (err) {
      Alert.alert('Could not load donors', getApiError(err, 'Could not load donors.'));
    } finally {
      setDonorsLoading(false);
    }
  };

  const toggleSelectUser = (userId: number | null) => {
    if (!userId) {
      return;
    }
    setSelectedUserIds(prev =>
      prev.includes(userId)
        ? prev.filter(id => id !== userId)
        : [...prev, userId],
    );
  };

  const selectAllDonors = () => {
    const allIds = Array.from(
      new Set(
        donors
          .map(d => d.userId)
          .filter((id): id is number => Boolean(id && id > 0)),
      ),
    );
    setSelectedUserIds(allIds);
  };

  const openReplyFor = (userIds: number[], label: string) => {
    if (userIds.length === 0) {
      Alert.alert(
        'No app user',
        'Selected donor(s) do not have an app account.',
      );
      return;
    }
    setReplyTargetIds(userIds);
    setReplyTargetLabel(label);
    setReplyText('');
    setReplyImageUrls([]);
    setReplyVideoUrls([]);
    setReplyAudioUrls([]);
    setReplyVisible(true);
  };

  const handlePickReplyImage = async () => {
    setReplyUploadingImage(true);
    try {
      const pickedList = await pickGalleryPhotos(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-image',
          {
            uri: picked.uri,
            type: picked.type || 'image/jpeg',
            name: picked.fileName || `temple_msg_${Date.now()}_${i}.jpg`,
          },
          'image',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setReplyImageUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload image', getApiError(err, 'Failed to upload image.'));
    } finally {
      setReplyUploadingImage(false);
    }
  };

  const handlePickReplyVideo = async () => {
    setReplyUploadingVideo(true);
    try {
      const pickedList = await pickGalleryVideos(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-video',
          {
            uri: picked.uri,
            type: picked.type || 'video/mp4',
            name: picked.fileName || `temple_msg_${Date.now()}_${i}.mp4`,
          },
          'video',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setReplyVideoUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload video', getApiError(err, 'Failed to upload video.'));
    } finally {
      setReplyUploadingVideo(false);
    }
  };

  const handlePickReplyAudio = async () => {
    setReplyUploadingAudio(true);
    try {
      const pickedList = await pickAudioFiles(10);
      if (!pickedList.length) {
        return;
      }
      const uploaded: string[] = [];
      for (let i = 0; i < pickedList.length; i += 1) {
        const picked = pickedList[i];
        if (!picked?.uri) {
          continue;
        }
        const url = await uploadMedia(
          '/admin/notifications/upload-audio',
          {
            uri: picked.uri,
            type: picked.type || 'audio/mpeg',
            name: picked.fileName || `temple_msg_${Date.now()}_${i}.mp3`,
          },
          'audio',
        );
        if (url) {
          uploaded.push(url);
        }
      }
      if (uploaded.length) {
        setReplyAudioUrls(prev => [
          ...prev,
          ...uploaded.filter(u => !prev.includes(u)),
        ]);
      }
    } catch (err) {
      Alert.alert('Could not upload audio', getApiError(err, 'Failed to upload audio.'));
    } finally {
      setReplyUploadingAudio(false);
    }
  };

  const sendReply = async () => {
    const hasMedia =
      replyImageUrls.length > 0 ||
      replyVideoUrls.length > 0 ||
      replyAudioUrls.length > 0;
    if (!donorsFor || (!replyText.trim() && !hasMedia) || replyTargetIds.length === 0) {
      Alert.alert('Message required', 'Please enter a message or attach media to send.');
      return;
    }
    setSendingReply(true);
    try {
      const res = await apiService.post(
        `/temple-reclaim/admin/requests/${donorsFor.id}/notify`,
        {
          userIds: replyTargetIds,
          message: replyText.trim(),
          title: `${donorsFor.templeName} · Update 🪔`,
          imageUrl: replyImageUrls[0] || '',
          videoUrl: replyVideoUrls[0] || '',
          audioUrl: replyAudioUrls[0] || '',
          imageUrls: replyImageUrls,
          videoUrls: replyVideoUrls,
          audioUrls: replyAudioUrls,
        },
      );
      const sent = Number(res.data?.data?.sentCount || replyTargetIds.length);
      setReplyVisible(false);
      Alert.alert('Sent', `Message sent to ${sent} donor(s).`);
    } catch (err) {
      Alert.alert('Send failed', getApiError(err, 'Could not send message.'));
    } finally {
      setSendingReply(false);
    }
  };

  const activeList =
    mode === 'ADD' ? ongoing : tab === 'ONGOING' ? ongoing : completed;

  return (
    <AdminScreenLayout
      title={screenTitle}
      tab="AdminMore"
      showBack
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void load(true)}
          tintColor={Colors.templeGold}
        />
      }
    >
      {mode === 'ADD' ? (
        <TouchableOpacity
          style={styles.addBtn}
          onPress={openAdd}
          activeOpacity={0.85}
        >
          <Text style={styles.addBtnText}>+ Add Temple</Text>
        </TouchableOpacity>
      ) : null}

      {mode === 'HISTORY' ? (
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'ONGOING' && styles.tabBtnActive]}
            onPress={() => setTab('ONGOING')}
          >
            <Text
              style={[
                styles.tabText,
                tab === 'ONGOING' && styles.tabTextActive,
              ]}
            >
              Ongoing ({ongoing.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'COMPLETED' && styles.tabBtnActive]}
            onPress={() => setTab('COMPLETED')}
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
      ) : null}

      {loading ? (
        <ActivityIndicator
          color={Colors.templeGold}
          size="large"
          style={styles.loader}
        />
      ) : error ? (
        <View style={styles.emptyBox}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => void load()}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : activeList.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {tab === 'COMPLETED'
              ? 'No completed temple requests yet.'
              : mode === 'ADD'
              ? 'No ongoing temple requests yet. Tap "+ Add Temple" to create one.'
              : 'No ongoing temple requests yet.'}
          </Text>
        </View>
      ) : (
        activeList.map(item => {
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
              <Text style={styles.cardTitle}>{item.templeName}</Text>
              {item.address ? (
                <Text style={styles.cardSub}>📍 {item.address}</Text>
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
              {item.description ? (
                <Text style={styles.cardDesc} numberOfLines={3}>
                  {item.description}
                </Text>
              ) : null}

              <View style={styles.moneyRow}>
                <Text style={styles.moneyTag}>
                  Target: {formatRupees(item.targetAmount)}
                </Text>
                <Text style={[styles.moneyTag, { color: '#067647' }]}>
                  Collected: {formatRupees(item.collectedAmount)}
                </Text>
                <Text style={[styles.moneyTag, { color: '#B42318' }]}>
                  Remaining: {formatRupees(item.remainingAmount)}
                </Text>
              </View>

              <View style={styles.mediaBadges}>
                {item.imageUrl ? (
                  <Text style={styles.badge}>🖼 Image</Text>
                ) : null}
                {item.videoUrl ? (
                  <Text style={styles.badge}>🎬 Video</Text>
                ) : null}
                {item.audioUrl ? (
                  <Text style={styles.badge}>🔊 Audio</Text>
                ) : null}
              </View>

              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={styles.donorsBtn}
                  onPress={() => void openDonors(item)}
                >
                  <Text style={styles.donorsBtnText}>
                    View Donors ({item.donorCount})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => openEdit(item)}
                >
                  <Text style={styles.editBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.delBtn}
                  onPress={() => confirmDelete(item)}
                >
                  <Text style={styles.delBtnText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}

      {/* Add / Edit Temple Modal */}
      <Modal
        visible={formVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => !saving && setFormVisible(false)}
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
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit Temple Request' : 'Add Temple Request'}
              </Text>
              <TouchableOpacity
                onPress={() => !saving && setFormVisible(false)}
                style={styles.closeBtn}
              >
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.fixedSheetScroll}
              contentContainerStyle={{ paddingBottom: 8 + keyboardHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.inputLabel}>Temple Name *</Text>
              <TextInput
                style={styles.input}
                value={templeName}
                onChangeText={setTempleName}
                placeholder="Enter temple name"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>Description</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Describe the temple reclaim / rejuvenation need"
                placeholderTextColor={Colors.placeholder}
                multiline
                textAlignVertical="top"
              />

              <Text style={styles.inputLabel}>Address</Text>
              <TextInput
                style={styles.input}
                value={address}
                onChangeText={setAddress}
                placeholder="Village, Mandal, District, State"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>Location (optional)</Text>
              <TextInput
                style={styles.input}
                value={location}
                onChangeText={setLocation}
                placeholder="Google Maps link or 17.3850, 78.4867"
                placeholderTextColor={Colors.placeholder}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {location.trim() ? (
                <TouchableOpacity
                  onPress={() => openLocation(location)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.locationTestText}>
                    Tap to check this location
                  </Text>
                </TouchableOpacity>
              ) : null}

              <Text style={styles.inputLabel}>
                Money to Reclaim/Rejuvenate (₹) *
              </Text>
              <TextInput
                style={styles.input}
                value={targetAmount}
                onChangeText={setTargetAmount}
                keyboardType="numeric"
                placeholder="e.g. 30000"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>
                Media (Image, Video & Audio — upload any or all)
              </Text>
              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickImage()}
                  disabled={uploadingImage}
                >
                  {uploadingImage ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {imageUrls.length > 0
                        ? `🖼 Add Images (${imageUrls.length})`
                        : '🖼 Upload Images'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {imageUrls.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.thumbScroll}
                  contentContainerStyle={styles.thumbScrollContent}
                >
                  {imageUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.thumbWrap}>
                      <Image
                        source={{ uri: resolveMediaUrl(u) || undefined }}
                        style={styles.thumbImg}
                        resizeMode="cover"
                      />
                      <TouchableOpacity
                        style={styles.thumbRemoveBtn}
                        onPress={() =>
                          setImageUrls(prev => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Text style={styles.thumbRemoveText}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              ) : null}

              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickVideo()}
                  disabled={uploadingVideo}
                >
                  {uploadingVideo ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {videoUrls.length > 0
                        ? `🎬 Add Videos (${videoUrls.length})`
                        : '🎬 Upload Videos'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {videoUrls.length > 0 ? (
                <View style={styles.mediaChipList}>
                  {videoUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.mediaItemChip}>
                      <Text style={styles.mediaItemChipText}>
                        🎬 Video {idx + 1}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setVideoUrls(prev => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Text style={styles.mediaItemRemove}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickAudio()}
                  disabled={uploadingAudio}
                >
                  {uploadingAudio ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {audioUrls.length > 0
                        ? `🔊 Add Audios (${audioUrls.length})`
                        : '🔊 Upload Audios'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {audioUrls.length > 0 ? (
                <View style={styles.mediaChipList}>
                  {audioUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.mediaItemChip}>
                      <Text style={styles.mediaItemChipText}>
                        🔊 Audio {idx + 1}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setAudioUrls(prev => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Text style={styles.mediaItemRemove}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setFormVisible(false)}
                  disabled={saving}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                  onPress={() => void saveForm()}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={Colors.white} size="small" />
                  ) : (
                    <Text style={styles.saveText}>
                      {editingId ? 'Save Changes' : 'Create Request'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>

      {/* Admin View Donors Modal with Call, WhatsApp, Reply, Select Users, Up/Down Arrows */}
      <Modal
        visible={Boolean(donorsFor)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setDonorsFor(null)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              styles.donorsModalCard,
              { paddingBottom: sheetBottomPad },
            ]}
          >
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

            {donors.length > 0 ? (
              <View style={styles.selectToolbar}>
                <TouchableOpacity
                  style={styles.selectToolBtn}
                  onPress={selectAllDonors}
                >
                  <Text style={styles.selectToolText}>Select All</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.selectToolBtn}
                  onPress={() => setSelectedUserIds([])}
                >
                  <Text style={styles.selectToolText}>Clear</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.sendSelectedBtn,
                    selectedUserIds.length === 0 && { opacity: 0.5 },
                  ]}
                  disabled={selectedUserIds.length === 0}
                  onPress={() =>
                    openReplyFor(
                      selectedUserIds,
                      `${selectedUserIds.length} selected donor(s)`,
                    )
                  }
                >
                  <Text style={styles.sendSelectedText}>
                    Send Message ({selectedUserIds.length})
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={{ flex: 1, position: 'relative' }}>
              {donorsLoading ? (
                <ActivityIndicator
                  color={Colors.templeGold}
                  size="large"
                  style={styles.loader}
                />
              ) : donors.length === 0 ? (
                <Text style={styles.emptyText}>No donors yet.</Text>
              ) : (
                <ScrollView
                  ref={donorsScrollRef}
                  style={styles.donorsScroll}
                  contentContainerStyle={{ paddingBottom: 56 }}
                >
                  {donors.map(d => {
                    const isSelected = Boolean(
                      d.userId && selectedUserIds.includes(d.userId),
                    );
                    return (
                      <View key={d.id} style={styles.donorCard}>
                        <View style={styles.donorTopRow}>
                          <TouchableOpacity
                            style={[
                              styles.checkbox,
                              isSelected && styles.checkboxChecked,
                              !d.userId && { opacity: 0.35 },
                            ]}
                            disabled={!d.userId}
                            onPress={() => toggleSelectUser(d.userId)}
                          >
                            <Text style={styles.checkboxText}>
                              {isSelected ? '✓' : ''}
                            </Text>
                          </TouchableOpacity>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.donorName}>{d.donorName}</Text>
                            {d.donorCity ? (
                              <Text style={styles.donorMeta}>
                                📍 {d.donorCity}
                              </Text>
                            ) : null}
                            {d.donorPhone ? (
                              <Text style={styles.donorMeta}>
                                📞 {d.donorPhone}
                              </Text>
                            ) : null}
                          </View>
                          <Text style={styles.donorAmt}>
                            {formatRupees(d.amount)}
                          </Text>
                        </View>

                        <View style={styles.donorBtnRow}>
                          {d.donorPhone ? (
                            <>
                              <TouchableOpacity
                                style={styles.callBtn}
                                onPress={() => handleCall(d.donorPhone)}
                              >
                                <Text style={styles.callBtnText}>📞 Call</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.waBtn}
                                onPress={() => handleWhatsApp(d.donorPhone)}
                              >
                                <Text style={styles.waBtnText}>
                                  💬 WhatsApp
                                </Text>
                              </TouchableOpacity>
                            </>
                          ) : null}
                          {d.userId ? (
                            <TouchableOpacity
                              style={styles.replyBtn}
                              onPress={() =>
                                openReplyFor([d.userId!], d.donorName)
                              }
                            >
                              <Text style={styles.replyBtnText}>✉ Reply</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
              )}

              {/* Up / Down quick-jump arrows same as Users list */}
              {donors.length > 3 ? (
                <View style={styles.jumpArrows}>
                  <TouchableOpacity
                    style={styles.jumpBtn}
                    onPress={() =>
                      donorsScrollRef.current?.scrollTo({
                        y: 0,
                        animated: true,
                      })
                    }
                  >
                    <Text style={styles.jumpBtnText}>↑</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.jumpBtn}
                    onPress={() =>
                      donorsScrollRef.current?.scrollToEnd({ animated: true })
                    }
                  >
                    <Text style={styles.jumpBtnText}>↓</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {/* Reply / Broadcast Message Modal */}
      <Modal
        visible={replyVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => !sendingReply && setReplyVisible(false)}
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
              <Text style={styles.modalTitle}>
                Message to {replyTargetLabel}
              </Text>
              <TouchableOpacity
                onPress={() => !sendingReply && setReplyVisible(false)}
                style={styles.closeBtn}
              >
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.fixedSheetScroll}
              contentContainerStyle={{ paddingBottom: 8 + keyboardHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <TextInput
                style={[styles.input, styles.textArea]}
                value={replyText}
                onChangeText={setReplyText}
                placeholder="Write your update or reply message..."
                placeholderTextColor={Colors.placeholder}
                multiline
                textAlignVertical="top"
              />

              <Text style={styles.inputLabel}>
                Attach Media (Images, Videos & Audios — optional)
              </Text>
              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickReplyImage()}
                  disabled={replyUploadingImage}
                >
                  {replyUploadingImage ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {replyImageUrls.length > 0
                        ? `🖼 Add Images (${replyImageUrls.length})`
                        : '🖼 Upload Images'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {replyImageUrls.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.thumbScroll}
                  contentContainerStyle={styles.thumbScrollContent}
                >
                  {replyImageUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.thumbWrap}>
                      <Image
                        source={{ uri: resolveMediaUrl(u) || undefined }}
                        style={styles.thumbImg}
                        resizeMode="cover"
                      />
                      <TouchableOpacity
                        style={styles.thumbRemoveBtn}
                        onPress={() =>
                          setReplyImageUrls(prev =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <Text style={styles.thumbRemoveText}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              ) : null}

              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickReplyVideo()}
                  disabled={replyUploadingVideo}
                >
                  {replyUploadingVideo ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {replyVideoUrls.length > 0
                        ? `🎬 Add Videos (${replyVideoUrls.length})`
                        : '🎬 Upload Videos'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {replyVideoUrls.length > 0 ? (
                <View style={styles.mediaChipList}>
                  {replyVideoUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.mediaItemChip}>
                      <Text style={styles.mediaItemChipText}>
                        🎬 Video {idx + 1}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setReplyVideoUrls(prev =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <Text style={styles.mediaItemRemove}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={styles.uploadRow}>
                <TouchableOpacity
                  style={styles.uploadBtn}
                  onPress={() => void handlePickReplyAudio()}
                  disabled={replyUploadingAudio}
                >
                  {replyUploadingAudio ? (
                    <ActivityIndicator
                      size="small"
                      color={Colors.sacredBrown}
                    />
                  ) : (
                    <Text style={styles.uploadBtnText}>
                      {replyAudioUrls.length > 0
                        ? `🔊 Add Audios (${replyAudioUrls.length})`
                        : '🔊 Upload Audios'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
              {replyAudioUrls.length > 0 ? (
                <View style={styles.mediaChipList}>
                  {replyAudioUrls.map((u, idx) => (
                    <View key={`${u}_${idx}`} style={styles.mediaItemChip}>
                      <Text style={styles.mediaItemChipText}>
                        🔊 Audio {idx + 1}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setReplyAudioUrls(prev =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <Text style={styles.mediaItemRemove}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setReplyVisible(false)}
                  disabled={sendingReply}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, sendingReply && { opacity: 0.6 }]}
                  onPress={() => void sendReply()}
                  disabled={sendingReply}
                >
                  {sendingReply ? (
                    <ActivityIndicator color={Colors.white} size="small" />
                  ) : (
                    <Text style={styles.saveText}>Send Message</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>
    </AdminScreenLayout>
  );
};

export default AdminTempleReclaimScreen;

const styles = StyleSheet.create({
  addBtn: {
    backgroundColor: Colors.templeGold,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  addBtnText: { color: Colors.white, fontWeight: '800', fontSize: 15 },
  tabRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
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
    backgroundColor: Colors.sacredBrown,
    borderColor: Colors.sacredBrown,
  },
  tabText: { fontSize: 13, fontWeight: '700', color: Colors.sacredBrown },
  tabTextActive: { color: Colors.white },
  loader: { marginTop: 32 },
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
    paddingVertical: 10,
  },
  errorText: { color: '#B42318', marginBottom: 10, textAlign: 'center' },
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
  cardImage: { width: '100%', height: 150, borderRadius: 12, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: Colors.sacredBrown },
  cardSub: { fontSize: 13, color: Colors.textSecondary, marginTop: 4 },
  cardDesc: { fontSize: 13, color: '#4A3B2C', marginTop: 6, lineHeight: 19 },
  moneyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
  },
  moneyTag: { fontSize: 12, fontWeight: '800', color: Colors.sacredBrown },
  mediaBadges: { flexDirection: 'row', gap: 8, marginTop: 8 },
  badge: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.sacredBrown,
    backgroundColor: '#FDF6EC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  donorsBtn: {
    flex: 1,
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: Colors.templeGold,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  donorsBtnText: { color: Colors.sacredBrown, fontWeight: '800', fontSize: 12 },
  editBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
  },
  editBtnText: { color: '#1D4ED8', fontWeight: '800', fontSize: 12 },
  delBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
  },
  delBtnText: { color: '#B42318', fontWeight: '800', fontSize: 12 },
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
  donorsModalCard: { height: '85%' },
  locationBtn: {
    alignSelf: 'flex-start',
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#E8F1FB',
    borderWidth: 1,
    borderColor: '#9BC1EA',
  },
  locationBtnText: { fontSize: 13, fontWeight: '800', color: '#1D5FA8' },
  locationTestText: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '700',
    color: '#1D5FA8',
    textDecorationLine: 'underline',
  },
  fixedSheet: { height: '90%', maxHeight: '90%' },
  fixedSheetScroll: { flex: 1 },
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
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  textArea: { minHeight: 84 },
  uploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  uploadBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    backgroundColor: '#FDF6EC',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  uploadBtnText: { fontSize: 13, fontWeight: '700', color: Colors.sacredBrown },
  clearBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
  },
  clearBtnText: { fontSize: 12, fontWeight: '700', color: '#B42318' },
  previewImg: {
    width: '100%',
    height: 120,
    borderRadius: 10,
    marginTop: 8,
  },
  thumbScroll: {
    marginTop: 8,
    marginBottom: 4,
  },
  thumbScrollContent: {
    gap: 8,
  },
  thumbWrap: {
    position: 'relative',
    width: 82,
    height: 82,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  mediaChipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  mediaItemChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  mediaItemChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  mediaItemRemove: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B91C1C',
  },
  modalFooter: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
  },
  cancelText: { color: Colors.sacredBrown, fontWeight: '700' },
  saveBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: Colors.templeGold,
    alignItems: 'center',
  },
  saveText: { color: Colors.white, fontWeight: '800' },
  selectToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  selectToolBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: '#FDF6EC',
  },
  selectToolText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  sendSelectedBtn: {
    flex: 1,
    backgroundColor: Colors.leafGreen,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  sendSelectedText: { color: Colors.white, fontWeight: '800', fontSize: 12 },
  donorsScroll: { flex: 1 },
  donorCard: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#FFFDF9',
  },
  donorTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxChecked: {
    backgroundColor: Colors.leafGreen,
    borderColor: Colors.leafGreen,
  },
  checkboxText: { color: Colors.white, fontWeight: '800', fontSize: 13 },
  donorName: { fontSize: 14, fontWeight: '800', color: Colors.sacredBrown },
  donorMeta: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  donorAmt: { fontSize: 15, fontWeight: '800', color: '#067647' },
  donorBtnRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  callBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
  },
  callBtnText: { color: '#1D4ED8', fontWeight: '700', fontSize: 12 },
  waBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ECFDF3',
  },
  waBtnText: { color: '#067647', fontWeight: '700', fontSize: 12 },
  replyBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: Colors.templeGold,
  },
  replyBtnText: { color: Colors.sacredBrown, fontWeight: '700', fontSize: 12 },
  jumpArrows: {
    position: 'absolute',
    right: 6,
    bottom: 8,
    gap: 8,
  },
  jumpBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  jumpBtnText: { color: Colors.white, fontSize: 16, fontWeight: '800' },
});
