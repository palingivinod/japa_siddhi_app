import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Linking,
  Modal,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AudioRecorderPlayer, {
  AudioEncoderAndroidType,
  AudioSourceAndroidType,
  AVEncoderAudioQualityIOSType,
  AVEncodingOption,
  OutputFormatAndroidType,
} from 'react-native-audio-recorder-player';

import Colors from '../../theme/colors';
import apiService, { getApiError } from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import KeyboardSheetBackdrop, {
  useKeyboardHeight,
} from '../../components/KeyboardSheetBackdrop';
import { useSheetBottomPad } from '../../utils/safeArea';

type Category = { key: string; label: string };

type TodoItem = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  description: string;
  mobile: string;
  audioUrl: string;
  createdAt: string;
  updatedAt: string;
};

const FALLBACK_CATEGORIES: Category[] = [
  { key: 'all', label: 'All' },
  { key: 'anna_seva', label: 'Anna Seva (Daily Activities)' },
  { key: 'homam', label: 'Homam / Abhishekam (Daily Activities)' },
  {
    key: 'other_spiritual',
    label: 'Other Spiritual Activities (Daily Activities)',
  },
  { key: 'baanalingam', label: 'Baanalingam' },
  { key: 'bhirava_pendant', label: 'Bhirava Pendant' },
  { key: 'ramakoti_books', label: 'Ramakoti Books' },
  { key: 'siva_koti_books', label: 'Siva Koti Books' },
  { key: 'homa_bhasmam', label: 'Homa Bhasmam' },
  { key: 'pooja_bhasmam', label: 'Pooja Bhasmam' },
  { key: 'yantras', label: 'Yantras' },
  { key: 'autopay_requests', label: 'Auto Pay Requests' },
  { key: 'orders', label: 'Orders' },
  { key: 'nithya_homam', label: 'Nithya Homam' },
  { key: 'anna_santharpana', label: 'Anna Santharpana' },
  { key: 'rewards', label: 'Rewards' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'other', label: 'Other' },
];

const copyDetail = (text?: string | null, label = 'Detail') => {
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
  if (!mobile) return;
  const clean = mobile.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Could not open phone dialer', 'Unable to open phone dialer.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  if (!mobile) return;
  let clean = mobile.replace(/[^\d]/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('Could not open WhatsApp', 'Unable to open WhatsApp.');
  });
};

const emptyForm = () => ({
  title: '',
  description: '',
  mobile: '',
});

const ensureMicPermission = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') {
    return true;
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: 'Microphone permission',
      message: 'Japa Siddhi needs the microphone to record todo audio notes.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    },
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
};

/** Admin todo list by area — title / description / mobile / audio optional. */
const AdminTodosScreen = () => {
  const sheetBottomPad = useSheetBottomPad(16);
  const keyboardHeight = useKeyboardHeight();
  const [categories, setCategories] = useState<Category[]>(FALLBACK_CATEGORIES);
  const [category, setCategory] = useState('all');
  const [items, setItems] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TodoItem | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [formCategory, setFormCategory] = useState('other');
  const [saving, setSaving] = useState(false);

  const [recordingTodoId, setRecordingTodoId] = useState<string | null>(null);
  const [playingTodoId, setPlayingTodoId] = useState<string | null>(null);
  const [audioBusyId, setAudioBusyId] = useState<string | null>(null);
  const [recordSecs, setRecordSecs] = useState(0);

  const recorderRef = useRef(new AudioRecorderPlayer());
  const recordingTodoIdRef = useRef<string | null>(null);
  const playingTodoIdRef = useRef<string | null>(null);

  const selectableCategories = useMemo(
    () => categories.filter(item => item.key !== 'all'),
    [categories],
  );

  const selectedLabel =
    categories.find(item => item.key === category)?.label || 'All';

  const stopPlaybackQuietly = useCallback(async () => {
    try {
      await recorderRef.current.stopPlayer();
      recorderRef.current.removePlayBackListener();
    } catch {
      // ignore
    }
    playingTodoIdRef.current = null;
    setPlayingTodoId(null);
  }, []);

  const stopRecordingQuietly = useCallback(async () => {
    try {
      await recorderRef.current.stopRecorder();
      recorderRef.current.removeRecordBackListener();
    } catch {
      // ignore
    }
    recordingTodoIdRef.current = null;
    setRecordingTodoId(null);
    setRecordSecs(0);
  }, []);

  useEffect(() => {
    return () => {
      void stopPlaybackQuietly();
      void stopRecordingQuietly();
    };
  }, [stopPlaybackQuietly, stopRecordingQuietly]);

  const load = useCallback(
    async (opts?: { cat?: string }) => {
      const cat = opts?.cat ?? category;
      setLoading(true);
      setError('');
      try {
        const [catRes, listRes] = await Promise.all([
          apiService.get('/admin/todos/categories').catch(() => null),
          apiService.get('/admin/todos', { params: { category: cat } }),
        ]);
        const nextCats = Array.isArray(catRes?.data?.data)
          ? catRes.data.data
          : FALLBACK_CATEGORIES;
        if (nextCats.length) {
          setCategories(nextCats);
        }
        const rows = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
        setItems(
          rows.map((row: any) => ({
            id: String(row.id),
            category: String(row.category || 'other'),
            categoryLabel: String(row.categoryLabel || row.category || 'Other'),
            title: String(row.title || ''),
            description: String(row.description || ''),
            mobile: String(row.mobile || ''),
            audioUrl: String(row.audioUrl || ''),
            createdAt: String(row.createdAt || ''),
            updatedAt: String(row.updatedAt || ''),
          })),
        );
      } catch (err) {
        setItems([]);
        setError(getApiError(err, 'Could not load todo list.'));
      } finally {
        setLoading(false);
      }
    },
    [category],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        void stopPlaybackQuietly();
        void stopRecordingQuietly();
      };
    }, [load, stopPlaybackQuietly, stopRecordingQuietly]),
  );

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm());
    setFormCategory(category === 'all' ? 'other' : category);
    setFormOpen(true);
  };

  const openEdit = (item: TodoItem) => {
    setEditing(item);
    setForm({
      title: item.title,
      description: item.description,
      mobile: item.mobile,
    });
    setFormCategory(item.category || 'other');
    setFormOpen(true);
  };

  const saveTask = async () => {
    setSaving(true);
    try {
      const payload = {
        category: formCategory,
        title: form.title,
        description: form.description,
        mobile: form.mobile,
      };
      if (editing) {
        await apiService.put(`/admin/todos/${editing.id}`, payload);
      } else {
        await apiService.post('/admin/todos', payload);
      }
      setFormOpen(false);
      setEditing(null);
      await load({ cat: category });
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save this task.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteTask = (item: TodoItem) => {
    Alert.alert(
      'Delete task?',
      item.title?.trim()
        ? `Delete “${item.title.trim()}”? Audio note will also be deleted.`
        : 'Delete this task? Audio note will also be deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                if (recordingTodoIdRef.current === item.id) {
                  await stopRecordingQuietly();
                }
                if (playingTodoIdRef.current === item.id) {
                  await stopPlaybackQuietly();
                }
                await apiService.delete(`/admin/todos/${item.id}`);
                await load({ cat: category });
              } catch (err) {
                Alert.alert(
                  'Delete failed',
                  getApiError(err, 'Could not delete this task.'),
                );
              }
            })();
          },
        },
      ],
    );
  };

  const uploadTodoAudio = async (todoId: string, localPath: string) => {
    const uri = localPath.startsWith('file://')
      ? localPath
      : `file://${localPath}`;
    const formData = new FormData();
    formData.append('audio', {
      uri,
      type: Platform.OS === 'ios' ? 'audio/m4a' : 'audio/mp4',
      name: `todo-${todoId}.${Platform.OS === 'ios' ? 'm4a' : 'mp4'}`,
    } as any);
    const response = await apiService.post(
      `/admin/todos/${todoId}/audio`,
      formData,
    );
    const uploaded = String(
      response.data?.data?.audioUrl || response.data?.data?.path || '',
    ).trim();
    if (!uploaded) {
      throw new Error('No audio URL returned');
    }
    setItems(current =>
      current.map(row =>
        row.id === todoId ? { ...row, audioUrl: uploaded } : row,
      ),
    );
  };

  const startRecording = async (todoId: string) => {
    const allowed = await ensureMicPermission();
    if (!allowed) {
      Alert.alert(
        'Microphone needed',
        'Allow microphone access to record todo audio.',
      );
      return;
    }
    try {
      await stopPlaybackQuietly();
      if (recordingTodoIdRef.current) {
        await stopRecordingQuietly();
      }
      setAudioBusyId(todoId);
      const path = await recorderRef.current.startRecorder(undefined, {
        AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
        AudioSourceAndroid: AudioSourceAndroidType.MIC,
        OutputFormatAndroid: OutputFormatAndroidType.MPEG_4,
        AVEncoderAudioQualityKeyIOS: AVEncoderAudioQualityIOSType.high,
        AVNumberOfChannelsKeyIOS: 1,
        AVFormatIDKeyIOS: AVEncodingOption.aac,
      });
      if (!path) {
        throw new Error('Recorder did not start');
      }
      recordingTodoIdRef.current = todoId;
      setRecordingTodoId(todoId);
      setRecordSecs(0);
      recorderRef.current.addRecordBackListener(meta => {
        setRecordSecs(Math.floor(Number(meta.currentPosition || 0) / 1000));
      });
    } catch (err: any) {
      recordingTodoIdRef.current = null;
      setRecordingTodoId(null);
      Alert.alert(
        'Record failed',
        err?.message || 'Could not start recording.',
      );
    } finally {
      setAudioBusyId(null);
    }
  };

  const stopAndSaveRecording = async (todoId: string) => {
    setAudioBusyId(todoId);
    try {
      const localPath = await recorderRef.current.stopRecorder();
      recorderRef.current.removeRecordBackListener();
      recordingTodoIdRef.current = null;
      setRecordingTodoId(null);
      setRecordSecs(0);
      if (!localPath) {
        throw new Error('No recording file');
      }
      await uploadTodoAudio(todoId, localPath);
      if (Platform.OS === 'android') {
        ToastAndroid.show('Audio saved', ToastAndroid.SHORT);
      }
    } catch (err) {
      Alert.alert(
        'Save audio failed',
        getApiError(err, 'Could not save this recording.'),
      );
    } finally {
      setAudioBusyId(null);
    }
  };

  const playAudio = async (item: TodoItem) => {
    const url = String(item.audioUrl || '').trim();
    if (!url) {
      return;
    }
    try {
      if (recordingTodoIdRef.current) {
        await stopRecordingQuietly();
      }
      if (playingTodoIdRef.current === item.id) {
        await stopPlaybackQuietly();
        return;
      }
      await stopPlaybackQuietly();
      setAudioBusyId(item.id);
      await recorderRef.current.startPlayer(url);
      playingTodoIdRef.current = item.id;
      setPlayingTodoId(item.id);
      recorderRef.current.addPlayBackListener(meta => {
        const current = Number(meta.currentPosition || 0);
        const duration = Number(meta.duration || 0);
        if (duration > 0 && current >= duration - 80) {
          void stopPlaybackQuietly();
        }
      });
    } catch (err: any) {
      playingTodoIdRef.current = null;
      setPlayingTodoId(null);
      Alert.alert('Play failed', err?.message || 'Could not play audio.');
    } finally {
      setAudioBusyId(null);
    }
  };

  const removeAudio = (item: TodoItem) => {
    if (!item.audioUrl) {
      return;
    }
    Alert.alert('Remove audio?', 'Delete the recorded note for this task?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setAudioBusyId(item.id);
            try {
              if (playingTodoIdRef.current === item.id) {
                await stopPlaybackQuietly();
              }
              await apiService.delete(`/admin/todos/${item.id}/audio`);
              setItems(current =>
                current.map(row =>
                  row.id === item.id ? { ...row, audioUrl: '' } : row,
                ),
              );
            } catch (err) {
              Alert.alert(
                'Remove failed',
                getApiError(err, 'Could not remove audio.'),
              );
            } finally {
              setAudioBusyId(null);
            }
          })();
        },
      },
    ]);
  };

  const formatSecs = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <AdminScreenLayout title="Todo List" tab="AdminDashboard" showBack>
      <Text style={styles.heading}>Todo List</Text>
      <Text style={styles.sub}>
        Pick an area, add tasks (title, description, mobile — all optional).
        Record an audio note on any task. Deleting a task also deletes its
        audio.
      </Text>

      <Text style={styles.fieldLabel}>Area</Text>
      <TouchableOpacity
        style={styles.dropdown}
        onPress={() => setDropdownOpen(true)}
        activeOpacity={0.85}
      >
        <Text style={styles.dropdownValue}>{selectedLabel}</Text>
        <Text style={styles.dropdownChevron}>▼</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.addBtn}
        onPress={openAdd}
        activeOpacity={0.85}
      >
        <Text style={styles.addBtnText}>＋ Add task</Text>
      </TouchableOpacity>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <TouchableOpacity onPress={() => void load()}>
          <Text style={styles.error}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <Text style={styles.empty}>No tasks in this area yet.</Text>
      ) : null}

      {!loading && !error
        ? items.map(item => {
            const mobile = item.mobile.trim();
            const title = item.title.trim() || 'Untitled task';
            const isRecording = recordingTodoId === item.id;
            const isPlaying = playingTodoId === item.id;
            const busy = audioBusyId === item.id;
            const hasAudio = Boolean(item.audioUrl);
            return (
              <View key={item.id} style={styles.card}>
                {category === 'all' ? (
                  <Text style={styles.badge}>{item.categoryLabel}</Text>
                ) : null}
                <Text style={styles.cardTitle}>{title}</Text>
                {item.description.trim() ? (
                  <Text style={styles.cardDesc}>{item.description.trim()}</Text>
                ) : null}
                {mobile ? (
                  <View style={styles.mobileBlock}>
                    <Text style={styles.mobileText}>{mobile}</Text>
                    <View style={styles.contactRow}>
                      <TouchableOpacity
                        style={styles.contactBtn}
                        onPress={() => copyDetail(mobile, 'Mobile number')}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.contactBtnText}>Copy</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.contactBtn}
                        onPress={() => handleCall(mobile)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.contactBtnText}>Call</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.contactBtn, styles.whatsappBtn]}
                        onPress={() => handleWhatsApp(mobile)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.contactBtnText}>WhatsApp</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}

                <View style={styles.audioBlock}>
                  <Text style={styles.audioLabel}>
                    Audio note
                    {isRecording
                      ? ` · Recording ${formatSecs(recordSecs)}`
                      : ''}
                    {hasAudio && !isRecording ? ' · Saved' : ''}
                  </Text>
                  <View style={styles.audioRow}>
                    {isRecording ? (
                      <TouchableOpacity
                        style={[styles.audioBtn, styles.audioStopBtn]}
                        disabled={busy}
                        onPress={() => void stopAndSaveRecording(item.id)}
                        activeOpacity={0.85}
                      >
                        {busy ? (
                          <ActivityIndicator color={Colors.white} />
                        ) : (
                          <Text style={styles.audioBtnText}>Stop & Save</Text>
                        )}
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.audioBtn, styles.audioRecordBtn]}
                        disabled={busy || Boolean(recordingTodoId)}
                        onPress={() => void startRecording(item.id)}
                        activeOpacity={0.85}
                      >
                        {busy && !hasAudio ? (
                          <ActivityIndicator color={Colors.white} />
                        ) : (
                          <Text style={styles.audioBtnText}>
                            {hasAudio ? 'Re-record' : 'Record'}
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                    {hasAudio && !isRecording ? (
                      <TouchableOpacity
                        style={[styles.audioBtn, styles.audioPlayBtn]}
                        disabled={busy}
                        onPress={() => void playAudio(item)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.audioBtnText}>
                          {isPlaying ? 'Stop' : 'Play'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {hasAudio && !isRecording ? (
                      <TouchableOpacity
                        style={[styles.audioBtn, styles.audioRemoveBtn]}
                        disabled={busy}
                        onPress={() => removeAudio(item)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.audioRemoveText}>Remove</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.editBtn}
                    onPress={() => openEdit(item)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.editBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => deleteTask(item)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        : null}

      <Modal
        visible={dropdownOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDropdownOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setDropdownOpen(false)}
        >
          <View style={styles.dropdownSheet}>
            <Text style={styles.sheetTitle}>Select area</Text>
            <ScrollView style={styles.sheetScroll}>
              {categories.map(item => (
                <TouchableOpacity
                  key={item.key}
                  style={[
                    styles.sheetRow,
                    category === item.key && styles.sheetRowActive,
                  ]}
                  onPress={() => {
                    setCategory(item.key);
                    setDropdownOpen(false);
                    void load({ cat: item.key });
                  }}
                >
                  <Text
                    style={[
                      styles.sheetRowText,
                      category === item.key && styles.sheetRowTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={formOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => !saving && setFormOpen(false)}
      >
        <KeyboardSheetBackdrop style={styles.formBackdrop}>
          <View style={[styles.formSheet, { paddingBottom: sheetBottomPad }]}>
            <Text style={styles.sheetTitle}>
              {editing ? 'Edit task' : 'Add task'}
            </Text>
            <Text style={styles.hint}>
              All fields are optional. Record audio from the task card after
              saving.
            </Text>

            <ScrollView
              style={styles.formScroll}
              contentContainerStyle={{ paddingBottom: 8 + keyboardHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.fieldLabel}>Area</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {selectableCategories.map(item => (
                  <TouchableOpacity
                    key={item.key}
                    style={[
                      styles.chip,
                      formCategory === item.key && styles.chipActive,
                    ]}
                    onPress={() => setFormCategory(item.key)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        formCategory === item.key && styles.chipTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Title</Text>
              <TextInput
                style={styles.input}
                value={form.title}
                onChangeText={text =>
                  setForm(prev => ({ ...prev, title: text }))
                }
                placeholder="Task title (optional)"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.fieldLabel}>Description</Text>
              <TextInput
                style={[styles.input, styles.inputMulti]}
                value={form.description}
                onChangeText={text =>
                  setForm(prev => ({ ...prev, description: text }))
                }
                placeholder="Description (optional)"
                placeholderTextColor={Colors.placeholder}
                multiline
                textAlignVertical="top"
              />

              <Text style={styles.fieldLabel}>Mobile number</Text>
              <TextInput
                style={styles.input}
                value={form.mobile}
                onChangeText={text =>
                  setForm(prev => ({ ...prev, mobile: text }))
                }
                placeholder="Mobile (optional)"
                placeholderTextColor={Colors.placeholder}
                keyboardType="phone-pad"
              />
            </ScrollView>

            <View style={styles.formActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                disabled={saving}
                onPress={() => setFormOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                disabled={saving}
                onPress={() => void saveTask()}
              >
                {saving ? (
                  <ActivityIndicator color={Colors.white} />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editing ? 'Save' : 'Add'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>
    </AdminScreenLayout>
  );
};

export default AdminTodosScreen;

const styles = StyleSheet.create({
  heading: { fontSize: 26, fontWeight: '800', color: Colors.sacredBrown },
  sub: { marginTop: 6, color: Colors.textSecondary, lineHeight: 20 },
  fieldLabel: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    backgroundColor: Colors.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dropdownValue: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  dropdownChevron: {
    fontSize: 12,
    color: Colors.templeGold,
    fontWeight: '800',
  },
  addBtn: {
    marginTop: 12,
    alignItems: 'center',
    backgroundColor: Colors.leafGreen,
    borderRadius: 12,
    paddingVertical: 12,
  },
  addBtnText: { color: Colors.white, fontWeight: '800', fontSize: 15 },
  center: { paddingVertical: 30, alignItems: 'center' },
  error: { color: '#B3261E', fontWeight: '700', marginTop: 16 },
  empty: {
    marginTop: 24,
    textAlign: 'center',
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  card: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  badge: {
    alignSelf: 'flex-start',
    marginBottom: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#F3E2C6',
    overflow: 'hidden',
    fontSize: 11,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  cardDesc: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textPrimary,
  },
  mobileBlock: { marginTop: 10 },
  mobileText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  contactRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  contactBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.sacredBrown,
  },
  whatsappBtn: { backgroundColor: '#128C7E' },
  contactBtnText: { color: Colors.white, fontWeight: '800', fontSize: 12 },
  audioBlock: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2EBE0',
  },
  audioLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  audioRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  audioBtn: {
    minWidth: 92,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    minHeight: 38,
  },
  audioRecordBtn: { backgroundColor: '#B45309' },
  audioStopBtn: { backgroundColor: '#DC2626' },
  audioPlayBtn: { backgroundColor: Colors.leafGreen },
  audioRemoveBtn: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: '#DC2626',
  },
  audioBtnText: { color: Colors.white, fontWeight: '800', fontSize: 12 },
  audioRemoveText: { color: '#B91C1C', fontWeight: '800', fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  editBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  editBtnText: { color: Colors.sacredBrown, fontWeight: '800' },
  deleteBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#DC2626',
  },
  deleteBtnText: { color: '#B91C1C', fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  dropdownSheet: {
    maxHeight: '70%',
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 14,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  sheetScroll: { maxHeight: 420 },
  sheetRow: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  sheetRowActive: { backgroundColor: '#F3E2C6' },
  sheetRowText: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  sheetRowTextActive: { color: Colors.sacredBrown, fontWeight: '800' },
  formBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  formSheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 16,
    paddingBottom: 28,
    height: '90%',
    maxHeight: '90%',
  },
  formScroll: {
    flex: 1,
  },
  hint: { color: Colors.textSecondary, marginBottom: 4 },
  chipRow: { gap: 8, paddingVertical: 4 },
  chip: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: Colors.white,
  },
  chipActive: {
    borderColor: Colors.sacredBrown,
    backgroundColor: '#F3E2C6',
  },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  chipTextActive: { color: Colors.sacredBrown, fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  inputMulti: { minHeight: 90 },
  formActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
  },
  cancelBtnText: { color: Colors.sacredBrown, fontWeight: '800' },
  saveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.leafGreen,
    minHeight: 46,
  },
  saveBtnText: { color: Colors.white, fontWeight: '800' },
});
