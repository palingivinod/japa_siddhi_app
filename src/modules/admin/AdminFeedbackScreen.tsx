import React, {useCallback, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import AdminMediaLink from './AdminMediaLink';
import {AdminFeedback} from './adminData';
import {matchesAdminSearch} from './adminSearch';

const formatFeedbackDate = (raw?: string | null) => {
  const str = String(raw || '').trim();
  if (!str) {
    return '';
  }
  const ms = Date.parse(
    str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') : str,
  );
  if (!Number.isFinite(ms)) {
    return str.slice(0, 16);
  }
  return new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const AdminFeedbackScreen = () => {
  const navigation = useNavigation<any>();
  const [items, setItems] = useState<AdminFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    try {
      const response = await apiService.get('/admin/feedback');
      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      setItems(
        rows.map((row: any) => ({
          id: String(row.id),
          name: row.name || `Feedback #${row.id}`,
          userId: row.userId ? String(row.userId) : '',
          userCode: String(row.userCode || '').trim(),
          mobileNumber: row.mobileNumber || '',
          japaCount: Number(row.japaCount) || 0,
          rating: row.rating || '',
          comment: row.comment || '',
          videoUrl: row.videoUrl || null,
          status: 'Pending',
          createdAt: String(row.createdAt || row.created_at || '').trim(),
        })),
      );
    } catch (err) {
      setItems([]);
      Alert.alert('Feedback', getApiError(err, 'Could not load feedback.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    load(true);
  };

  // Ignores spaces, dashes and +91 / 91 in phone numbers, and dashes in ids.
  const filteredItems = useMemo(
    () =>
      items.filter(item =>
        matchesAdminSearch(
          search,
          [
            item.name,
            item.userCode,
            item.userId,
            item.rating,
            item.comment,
            item.mobileNumber,
          ],
          [item.mobileNumber],
        ),
      ),
    [items, search],
  );

  return (
    <AdminScreenLayout
      title="Feedback Management"
      tab="AdminDashboard"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }>
      <Text style={styles.heading}>Feedback Management</Text>
      <Text style={styles.sub}>
        Ratings, comments, and any attached videos. Details are also emailed to
        admin.
      </Text>

      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name, phone, ID or comment..."
          placeholderTextColor={Colors.placeholder}
          value={search}
          onChangeText={setSearch}
        />
        {search ? (
          <TouchableOpacity onPress={() => setSearch('')} style={styles.clearBtn}>
            <Text style={styles.clearText}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={{marginVertical: 20}} />
      ) : null}

      {!loading && items.length === 0 ? (
        <Text style={styles.empty}>No feedback yet.</Text>
      ) : null}

      {!loading && items.length > 0 && filteredItems.length === 0 ? (
        <Text style={styles.empty}>No feedback matches your search.</Text>
      ) : null}

      {filteredItems.map(item => (
        <View key={item.id} style={styles.card}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() =>
              navigation.navigate('AdminFeedbackDetails', {
                feedbackId: item.id,
                userId: item.userId,
                name: item.name,
                userCode: item.userCode,
                mobileNumber: item.mobileNumber,
                japaCount: item.japaCount,
                rating: item.rating,
                comment: item.comment,
                videoUrl: item.videoUrl,
                createdAt: item.createdAt,
              })
            }>
            <Text style={styles.name}>{item.name}</Text>
            {item.mobileNumber ? (
              <Text style={styles.contact}>{item.mobileNumber}</Text>
            ) : null}
            {item.createdAt ? (
              <Text style={styles.date}>
                {formatFeedbackDate(item.createdAt)}
              </Text>
            ) : null}
            <Text style={styles.meta}>
              {item.rating ? `${item.rating} • ` : ''}
              {item.comment}
            </Text>
          </TouchableOpacity>
          <AdminMediaLink
            url={item.videoUrl}
            label="View attachment"
            emptyLabel="No video / image attached"
          />
        </View>
      ))}
    </AdminScreenLayout>
  );
};

export default AdminFeedbackScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  sub: {
    marginTop: 6,
    marginBottom: 16,
    color: Colors.textSecondary,
  },
  empty: {color: Colors.textSecondary, marginBottom: 12},
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
  },
  clearBtn: {padding: 4},
  clearText: {fontSize: 14, color: Colors.textSecondary},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginBottom: 10,
  },
  name: {
    fontWeight: '800',
    color: Colors.sacredBrown,
    fontSize: 16,
  },
  contact: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontWeight: '600',
    fontSize: 13,
  },
  date: {
    marginTop: 4,
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 13,
  },
  meta: {
    marginTop: 4,
    color: Colors.textSecondary,
  },
  link: {
    marginTop: 10,
    color: Colors.leafGreen,
    fontWeight: '800',
  },
  noMedia: {
    marginTop: 10,
    color: Colors.textLight,
  },
});
