import React, {useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import apiService, {getApiError} from '../../services/apiService';
import {pickAndCropPhotos} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';
import AdminScreenLayout from './AdminScreenLayout';

const AdminYantraEditScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const existingId = String(route.params?.id || '').trim();
  const isEdit = Boolean(existingId);

  const [title, setTitle] = useState(String(route.params?.title || ''));
  const [description, setDescription] = useState(
    String(route.params?.description || ''),
  );
  const [imageUrl, setImageUrl] = useState(
    String(route.params?.imageUrl || ''),
  );
  const [inStock, setInStock] = useState(route.params?.inStock !== false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const pickImage = async () => {
    try {
      const picked = await pickAndCropPhotos(1);
      if (!picked.length) {
        return;
      }
      const file = picked[0];
      setUploading(true);
      const formData = new FormData();
      formData.append('image', {
        uri: file.uri,
        type: file.type || 'image/jpeg',
        name: file.fileName || 'yantra.jpg',
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-image',
        formData,
        {headers: {'Content-Type': 'multipart/form-data'}},
      );
      const uploaded =
        response.data?.data?.imageUrl ||
        response.data?.data?.url ||
        response.data?.imageUrl ||
        '';
      if (!uploaded) {
        throw new Error('No image URL returned');
      }
      setImageUrl(String(uploaded));
    } catch (err: any) {
      const message = String(err?.message || '');
      if (message === 'native_module_missing') {
        Alert.alert(
          'Picker unavailable',
          'Rebuild the app so the media picker native module is linked.',
        );
        return;
      }
      if (message === 'permission') {
        Alert.alert('Permission needed', 'Allow gallery access to attach a photo.');
        return;
      }
      Alert.alert('Upload failed', getApiError(err, 'Could not upload photo.'));
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!title.trim()) {
      Alert.alert('Title required', 'Enter a title for this yantra item.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        imageUrl: imageUrl.trim(),
        inStock,
      };
      if (isEdit) {
        await apiService.put(
          `/admin/yantra-products/${encodeURIComponent(existingId)}`,
          payload,
        );
      } else {
        await apiService.post('/admin/yantra-products', payload);
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save yantra item.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminScreenLayout
      title={isEdit ? 'Edit yantra' : 'Add yantra'}
      tab="AdminDashboard"
      showBack>
      <Text style={styles.label}>Picture</Text>
      <TouchableOpacity
        style={styles.photoBox}
        onPress={() => void pickImage()}
        disabled={uploading}
        activeOpacity={0.85}>
        {uploading ? (
          <ActivityIndicator color={Colors.templeGold} />
        ) : imageUrl ? (
          <Image
            source={{uri: resolveMediaUrl(imageUrl) || undefined}}
            style={styles.photo}
            resizeMode="cover"
          />
        ) : (
          <Text style={styles.photoHint}>Tap to add picture</Text>
        )}
      </TouchableOpacity>

      <Text style={styles.label}>Title</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. Sri Chakra Yantra"
        placeholderTextColor={Colors.textSecondary}
      />

      <Text style={styles.label}>Description</Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={description}
        onChangeText={setDescription}
        placeholder="Short description for devotees"
        placeholderTextColor={Colors.textSecondary}
        multiline
        textAlignVertical="top"
      />

      <View style={styles.stockRow}>
        <Text style={styles.label}>In Stock</Text>
        <Switch
          value={inStock}
          onValueChange={setInStock}
          trackColor={{false: '#FCE7F3', true: '#C8E6C9'}}
          thumbColor={inStock ? Colors.leafGreen : '#BE185D'}
        />
      </View>

      <PrimaryButton
        title={saving ? 'SAVING…' : isEdit ? 'SAVE CHANGES' : 'ADD ITEM'}
        onPress={() => void save()}
        disabled={saving || uploading}
      />
    </AdminScreenLayout>
  );
};

export default AdminYantraEditScreen;

const styles = StyleSheet.create({
  label: {
    marginTop: 14,
    marginBottom: 6,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
  photoBox: {
    height: 180,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photo: {width: '100%', height: '100%'},
  photoHint: {color: Colors.textSecondary, fontWeight: '700'},
  input: {
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: Colors.textPrimary,
    backgroundColor: Colors.white,
    fontSize: 15,
  },
  area: {minHeight: 110},
  stockRow: {
    marginTop: 16,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
