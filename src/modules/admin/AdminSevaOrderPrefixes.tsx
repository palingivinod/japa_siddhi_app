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

type PrefixItem = {
  key: string;
  name: string;
  group: string;
  prefix: string;
  defaultPrefix: string;
  inheritsFrom?: string;
};

const example = (prefix: string) =>
  prefix === 'BL' ? 'BL-0001' : `${prefix}01`;

const AdminSevaOrderPrefixes = () => {
  const [items, setItems] = useState<PrefixItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/seva-order-prefixes');
      const rows: PrefixItem[] = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      setItems(rows);
      setDrafts(Object.fromEntries(rows.map(row => [row.key, row.prefix])));
    } catch (err) {
      setError(getApiError(err, 'Could not load order IDs.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const save = async (item: PrefixItem) => {
    const next = (drafts[item.key] || '').trim().toUpperCase();
    if (!(item.inheritsFrom && !next) && !/^[A-Z]{2,3}$/.test(next)) {
      Alert.alert('Invalid order ID', 'Enter 2 or 3 letters (A–Z).');
      return;
    }
    setSavingKey(item.key);
    try {
      const response = await apiService.put('/admin/seva-order-prefixes', {
        key: item.key,
        prefix: next,
      });
      const saved: PrefixItem = response.data?.data || {...item, prefix: next};
      setItems(current =>
        current.map(row => (row.key === item.key ? saved : row)),
      );
      setDrafts(current => ({...current, [item.key]: saved.prefix}));
    } catch (err) {
      Alert.alert('Could not save order ID', getApiError(err, 'Could not save order ID.'));
    } finally {
      setSavingKey('');
    }
  };

  const groups = Array.from(new Set(items.map(item => item.group)));

  return (
    <View style={styles.wrap}>
      <Text style={styles.section}>Order IDs</Text>
      <Text style={styles.hint}>
        Set 2 or 3 letters for each seva item. Changes apply to new orders
        only. Existing orders keep their IDs.
      </Text>
      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {groups.map(group => (
        <View key={group} style={styles.card}>
          <Text style={styles.group}>{group}</Text>
          {items
            .filter(item => item.group === group)
            .map(item => {
              const draft = drafts[item.key] ?? item.prefix;
              const parent = item.inheritsFrom
                ? items.find(row => row.key === item.inheritsFrom)?.prefix || ''
                : '';
              const shown = draft || parent;
              const dirty = draft !== item.prefix;
              const saving = savingKey === item.key;
              return (
                <View key={item.key} style={styles.row}>
                  <View style={styles.copy}>
                    <Text style={styles.name}>{item.name}</Text>
                    <Text style={styles.meta}>
                      {shown ? `e.g. ${example(shown)}` : 'No ID'}
                      {item.inheritsFrom && !draft ? ' · uses Yantras ID' : ''}
                    </Text>
                  </View>
                  <TextInput
                    style={styles.input}
                    value={draft}
                    placeholder={parent || 'ID'}
                    placeholderTextColor={Colors.textSecondary}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={3}
                    accessibilityLabel={`Order ID for ${item.name}`}
                    onChangeText={value =>
                      setDrafts(current => ({
                        ...current,
                        [item.key]: value.toUpperCase().replace(/[^A-Z]/g, ''),
                      }))
                    }
                  />
                  <TouchableOpacity
                    style={[styles.saveBtn, (!dirty || saving) && styles.saveOff]}
                    disabled={!dirty || saving}
                    onPress={() => void save(item)}>
                    <Text style={styles.saveText}>{saving ? '...' : 'Save'}</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
        </View>
      ))}
    </View>
  );
};

export default AdminSevaOrderPrefixes;

const styles = StyleSheet.create({
  wrap: {marginTop: 24, marginBottom: 20},
  section: {
    marginBottom: 6,
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  hint: {color: Colors.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: 10},
  error: {color: '#BE185D', fontSize: 13, marginBottom: 8},
  card: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  group: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 15},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12},
  copy: {flex: 1},
  name: {color: Colors.sacredBrown, fontWeight: '700', fontSize: 14},
  meta: {marginTop: 2, color: Colors.textSecondary, fontSize: 12},
  input: {
    width: 64,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    textAlign: 'center',
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
  saveBtn: {
    backgroundColor: Colors.leafGreen,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  saveOff: {opacity: 0.35},
  saveText: {color: Colors.white, fontWeight: '800', fontSize: 13},
});
