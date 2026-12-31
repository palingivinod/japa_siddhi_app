import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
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

type Platform = {
  id: number;
  name: string;
  trackingUrl: string;
};

const emptyForm = () => ({name: '', trackingUrl: ''});

const AdminDeliveryPlatformsScreen = () => {
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/delivery-platforms');
      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      setPlatforms(
        rows.map((row: any) => ({
          id: Number(row.id),
          name: String(row.name || ''),
          trackingUrl: String(row.trackingUrl || row.tracking_url || ''),
        })),
      );
    } catch (err) {
      setPlatforms([]);
      setError(getApiError(err, 'Could not load delivery platforms.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm());
  };

  const save = async () => {
    const name = form.name.trim();
    const trackingUrl = form.trackingUrl.trim();
    if (!name || !trackingUrl) {
      Alert.alert('Platform details required', 'Enter a platform name and tracking URL.');
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await apiService.put(`/admin/delivery-platforms/${editingId}`, {
          name,
          trackingUrl,
        });
      } else {
        await apiService.post('/admin/delivery-platforms', {
          name,
          trackingUrl,
        });
      }
      resetForm();
      await load();
    } catch (err) {
      Alert.alert(
        'Save failed',
        getApiError(err, 'Could not save this platform.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = (platform: Platform) => {
    Alert.alert(
      'Delete platform',
      `Remove ${platform.name}? Existing orders keep the saved name and track ID.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyId(platform.id);
              try {
                await apiService.delete(
                  `/admin/delivery-platforms/${platform.id}`,
                );
                if (editingId === platform.id) {
                  resetForm();
                }
                await load();
              } catch (err) {
                Alert.alert(
                  'Delete failed',
                  getApiError(err, 'Could not delete this platform.'),
                );
              } finally {
                setBusyId(0);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <AdminScreenLayout title="Delivery Platforms" tab="AdminOrders" showBack>
      <Text style={styles.heading}>Delivery Platforms</Text>
      <Text style={styles.sub}>
        Add a platform name and tracking URL. Out of DTDC orders use this list
        so you can select the platform and enter the track ID.
      </Text>

      <View style={styles.form}>
        <Text style={styles.label}>Platform name</Text>
        <TextInput
          style={styles.input}
          value={form.name}
          onChangeText={name => setForm(prev => ({...prev, name}))}
          placeholder="Post"
          placeholderTextColor={Colors.textSecondary}
        />
        <Text style={styles.label}>Tracking URL</Text>
        <TextInput
          style={styles.input}
          value={form.trackingUrl}
          onChangeText={trackingUrl =>
            setForm(prev => ({...prev, trackingUrl}))
          }
          placeholder="https://www.indiapost.gov.in/"
          placeholderTextColor={Colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Text style={styles.hint}>
          Use {'{id}'} in the URL when the site can open with the track ID
          already filled. Leave it out when the devotee pastes the ID.
        </Text>
        <View style={styles.formActions}>
          {editingId ? (
            <TouchableOpacity style={styles.ghostBtn} onPress={resetForm}>
              <Text style={styles.ghostBtnText}>CANCEL</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.saveBtn, saving && styles.disabled]}
            disabled={saving}
            onPress={() => void save()}>
            <Text style={styles.saveBtnText}>
              {saving ? '...' : editingId ? 'UPDATE' : 'ADD PLATFORM'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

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

      {!loading && !error && platforms.length === 0 ? (
        <Text style={styles.empty}>No delivery platforms yet.</Text>
      ) : null}

      {platforms.map(platform => {
        const busy = busyId === platform.id;
        return (
          <View key={platform.id} style={styles.card}>
            <Text style={styles.name}>{platform.name}</Text>
            <Text style={styles.url}>{platform.trackingUrl}</Text>
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.editBtn, busy && styles.disabled]}
                disabled={busy}
                onPress={() => {
                  setEditingId(platform.id);
                  setForm({
                    name: platform.name,
                    trackingUrl: platform.trackingUrl,
                  });
                }}>
                <Text style={styles.editBtnText}>EDIT</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.deleteBtn, busy && styles.disabled]}
                disabled={busy}
                onPress={() => remove(platform)}>
                <Text style={styles.deleteBtnText}>
                  {busy ? '...' : 'DELETE'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </AdminScreenLayout>
  );
};

export default AdminDeliveryPlatformsScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 26, fontWeight: '800', color: Colors.sacredBrown},
  sub: {
    marginTop: 6,
    marginBottom: 14,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  form: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 14,
  },
  label: {
    marginTop: 8,
    marginBottom: 6,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    backgroundColor: '#FFFDF8',
  },
  hint: {
    marginTop: 8,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  formActions: {flexDirection: 'row', gap: 8, marginTop: 12},
  saveBtn: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: Colors.templeGold,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveBtnText: {fontWeight: '800', color: Colors.white, fontSize: 13},
  ghostBtn: {
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  ghostBtnText: {fontWeight: '800', color: Colors.sacredBrown, fontSize: 13},
  center: {paddingVertical: 28, alignItems: 'center'},
  error: {color: '#B3261E', fontWeight: '700', marginBottom: 12},
  empty: {color: Colors.textSecondary, lineHeight: 20, marginTop: 8},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 10,
  },
  name: {fontSize: 16, fontWeight: '800', color: Colors.sacredBrown},
  url: {marginTop: 6, color: Colors.textSecondary, fontSize: 13, lineHeight: 18},
  actions: {flexDirection: 'row', gap: 8, marginTop: 12},
  editBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingVertical: 11,
    alignItems: 'center',
  },
  editBtnText: {fontWeight: '800', color: Colors.sacredBrown, fontSize: 13},
  deleteBtn: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: '#B3261E',
    paddingVertical: 11,
    alignItems: 'center',
  },
  deleteBtnText: {fontWeight: '800', color: Colors.white, fontSize: 13},
  disabled: {opacity: 0.6},
});
