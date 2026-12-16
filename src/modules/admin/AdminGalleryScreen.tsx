import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {getApiError} from '../../services/apiService';
import {pickCroppedPhoto} from '../../services/cropPhoto';
import {
  categoryCover,
  categoryLabel,
  createAdminGalleryCategory,
  deleteAdminGalleryCategory,
  GalleryCategory,
  isTopLevelCategory,
  loadAdminGallery,
} from '../../services/galleryApi';
import type {PickedPhoto} from '../../services/profilePhoto';
import AdminScreenLayout from './AdminScreenLayout';

const AdminGalleryScreen = () => {
  const navigation = useNavigation<any>();
  const [categories, setCategories] = useState<GalleryCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<PickedPhoto | null>(null);
  const [image, setImage] = useState<PickedPhoto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const catalog = await loadAdminGallery();
      setCategories((catalog.categories || []).filter(isTopLevelCategory));
    } catch (err: any) {
      Alert.alert('Gallery', getApiError(err, 'Could not load gallery.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const pick = async (which: 'icon' | 'image') => {
    try {
      const picked = await pickCroppedPhoto({
        title: which === 'icon' ? 'Category icon' : 'Category image',
        camera: 'Camera',
        gallery: 'Gallery',
        cancel: 'Cancel',
      });
      if (!picked) {
        return;
      }
      if (which === 'icon') {
        setIcon(picked);
      } else {
        setImage(picked);
      }
    } catch (err: any) {
      Alert.alert('Photo', err?.message || 'Could not pick a photo.');
    }
  };

  const saveCategory = async () => {
    if (saving) {
      return;
    }
    if (!title.trim() && !description.trim() && !icon && !image) {
      Alert.alert(
        'Category',
        'Add a title, description, icon, or image. All of these are optional, but at least one is needed.',
      );
      return;
    }
    setSaving(true);
    try {
      const catalog = await createAdminGalleryCategory({
        title: title.trim(),
        description: description.trim(),
        icon,
        image,
      });
      setCategories((catalog.categories || []).filter(isTopLevelCategory));
      setTitle('');
      setDescription('');
      setIcon(null);
      setImage(null);
    } catch (err: any) {
      Alert.alert('Category', getApiError(err, 'Could not add category.'));
    } finally {
      setSaving(false);
    }
  };

  const removeCategory = (category: GalleryCategory) => {
    Alert.alert(
      'Delete category',
      'This removes the category, its subcategories, and every post inside them.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const catalog = await deleteAdminGalleryCategory(category.id);
              setCategories(
                (catalog.categories || []).filter(isTopLevelCategory),
              );
            } catch (err: any) {
              Alert.alert(
                'Delete failed',
                getApiError(err, 'Could not delete this category.'),
              );
            }
          },
        },
      ],
    );
  };

  return (
    <AdminScreenLayout title="Galary" tab="AdminDashboard">
      <Text style={styles.heading}>Galary</Text>
      <Text style={styles.sub}>
        Create a category, then open it to add subcategories or image, video,
        and audio posts. Title, description, icon, and image are optional.
      </Text>

      <Text style={styles.label}>Title (optional)</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder="Category title"
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>Description (optional)</Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={description}
        onChangeText={setDescription}
        placeholder="Category description"
        placeholderTextColor={Colors.placeholder}
        multiline
      />

      <View style={styles.pickRow}>
        <TouchableOpacity style={styles.pickBtn} onPress={() => void pick('icon')}>
          <Text style={styles.pickText}>
            {icon ? 'Change icon' : 'Add icon (optional)'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.pickBtn}
          onPress={() => void pick('image')}>
          <Text style={styles.pickText}>
            {image ? 'Change image' : 'Add image (optional)'}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.previewRow}>
        {icon ? <Image source={{uri: icon.uri}} style={styles.iconPreview} /> : null}
        {image ? (
          <Image source={{uri: image.uri}} style={styles.imagePreview} />
        ) : null}
      </View>

      <TouchableOpacity
        style={styles.saveBtn}
        onPress={() => void saveCategory()}
        disabled={saving}>
        {saving ? (
          <ActivityIndicator color={Colors.white} />
        ) : (
          <Text style={styles.saveText}>Create category</Text>
        )}
      </TouchableOpacity>

      <Text style={styles.section}>Categories</Text>
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} />
      ) : categories.length === 0 ? (
        <Text style={styles.empty}>No categories yet.</Text>
      ) : (
        categories.map(category => {
          const cover = categoryCover(category);
          return (
            <View key={category.id} style={styles.card}>
              <TouchableOpacity
                style={styles.cardMain}
                onPress={() =>
                  navigation.navigate('AdminGalleryCategory', {
                    categoryId: category.id,
                    title: categoryLabel(category, 'Gallery'),
                  })
                }>
                {cover ? (
                  <Image source={{uri: cover}} style={styles.cover} />
                ) : (
                  <View style={[styles.cover, styles.coverFallback]}>
                    <Text>🖼️</Text>
                  </View>
                )}
                <View style={styles.copy}>
                  <Text style={styles.cardTitle}>
                    {category.title || 'Untitled category'}
                  </Text>
                  {category.description ? (
                    <Text style={styles.cardDesc} numberOfLines={2}>
                      {category.description}
                    </Text>
                  ) : null}
                  <Text style={styles.open}>Open to add subcategories or posts</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removeCategory(category)}>
                <Text style={styles.delete}>Delete</Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}
    </AdminScreenLayout>
  );
};

export default AdminGalleryScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  sub: {
    marginTop: 6,
    marginBottom: 14,
    color: Colors.leafGreen,
    fontWeight: '600',
  },
  label: {
    marginTop: 8,
    marginBottom: 4,
    color: Colors.sacredBrown,
    fontWeight: '700',
  },
  input: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.sacredBrown,
  },
  area: {minHeight: 80, textAlignVertical: 'top'},
  pickRow: {flexDirection: 'row', gap: 8, marginTop: 12},
  pickBtn: {
    flex: 1,
    backgroundColor: Colors.iconBackground,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pickText: {color: Colors.sacredBrown, fontWeight: '800', textAlign: 'center'},
  previewRow: {flexDirection: 'row', gap: 10, marginTop: 10},
  iconPreview: {width: 48, height: 48, borderRadius: 24},
  imagePreview: {width: 96, height: 64, borderRadius: 10},
  saveBtn: {
    marginTop: 14,
    backgroundColor: Colors.templeGold,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveText: {color: Colors.white, fontWeight: '800', fontSize: 16},
  section: {
    marginTop: 22,
    marginBottom: 10,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  empty: {color: Colors.leafGreen, fontWeight: '600'},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 10,
    marginBottom: 10,
  },
  cardMain: {flexDirection: 'row', alignItems: 'center'},
  cover: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: Colors.iconBackground,
  },
  coverFallback: {alignItems: 'center', justifyContent: 'center'},
  copy: {flex: 1, marginLeft: 10},
  cardTitle: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 16},
  cardDesc: {marginTop: 2, color: Colors.leafGreen, fontWeight: '600'},
  open: {marginTop: 4, color: Colors.templeGold, fontWeight: '700'},
  delete: {
    marginTop: 8,
    color: Colors.error,
    fontWeight: '800',
    textAlign: 'right',
  },
});
