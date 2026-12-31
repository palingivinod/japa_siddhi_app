import React, {useEffect, useMemo, useRef, useState} from 'react';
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
import {launchImageLibrary} from 'react-native-image-picker';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import apiService, {getApiError} from '../../services/apiService';
import {pickAndCropPhotos} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';
import {autoTranslateFields} from '../../services/translationService';
import {parseTranslationsMap} from '../../utils/localizedContent';
import AdminScreenLayout from './AdminScreenLayout';
import AdminLanguageTabs, {
  ADMIN_LANGUAGES,
  AdminSupportedLang,
} from './components/AdminLanguageTabs';

interface ProductLangFields {
  title: string;
  description: string;
}

const emptyFields = (): ProductLangFields => ({
  title: '',
  description: '',
});

const defaultTranslations = (): Record<
  AdminSupportedLang,
  ProductLangFields
> => ({
  en: emptyFields(),
  te: emptyFields(),
  hi: emptyFields(),
  ta: emptyFields(),
  kn: emptyFields(),
});

const hydrateTranslations = (
  raw: unknown,
  fallbackTitle = '',
  fallbackDescription = '',
): Record<AdminSupportedLang, ProductLangFields> => {
  const base = defaultTranslations();
  const parsed = parseTranslationsMap<Partial<ProductLangFields>>(raw);
  ADMIN_LANGUAGES.forEach(item => {
    const pack = parsed[item.code] || {};
    base[item.code] = {
      title: String(pack.title || '').trim(),
      description: String(pack.description || '').trim(),
    };
  });
  if (!base.en.title && fallbackTitle) {
    base.en.title = fallbackTitle;
  }
  if (!base.en.description && fallbackDescription) {
    base.en.description = fallbackDescription;
  }
  return base;
};

const AdminSevaCategoryItemEditScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const categoryId = String(route.params?.categoryId || '').trim();
  const categoryName = String(route.params?.categoryName || 'Seva item').trim();
  const existingId = String(route.params?.id || '').trim();
  const isEdit = Boolean(existingId);

  const [activeLang, setActiveLang] = useState<AdminSupportedLang>('en');
  const initialTranslations = useMemo(
    () =>
      hydrateTranslations(
        route.params?.translations,
        String(route.params?.title || ''),
        String(route.params?.description || ''),
      ),
    // Hydrate once from navigation params when opening the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [translations, setTranslations] = useState(initialTranslations);
  const [imageUrl, setImageUrl] = useState(
    String(route.params?.imageUrl || ''),
  );
  const [inStock, setInStock] = useState(route.params?.inStock !== false);
  const [showInOrderFilters, setShowInOrderFilters] = useState(
    route.params?.showInOrderFilters !== false,
  );
  const [japaUnlockCount, setJapaUnlockCount] = useState(
    String(
      route.params?.japaUnlockCount > 0 ? route.params.japaUnlockCount : '',
    ),
  );
  const [shippedNotifyTitle, setShippedNotifyTitle] = useState(
    String(route.params?.shippedNotifyTitle || ''),
  );
  const [shippedNotifyMessage, setShippedNotifyMessage] = useState(
    String(route.params?.shippedNotifyMessage || ''),
  );
  const [shippedNotifyImageUrl, setShippedNotifyImageUrl] = useState(
    String(route.params?.shippedNotifyImageUrl || ''),
  );
  const [shippedNotifyVideoUrl, setShippedNotifyVideoUrl] = useState(
    String(route.params?.shippedNotifyVideoUrl || ''),
  );
  const [uploading, setUploading] = useState(false);
  const [uploadingShippedImage, setUploadingShippedImage] = useState(false);
  const [uploadingShippedVideo, setUploadingShippedVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [lastAutoTranslatedAt, setLastAutoTranslatedAt] = useState<
    number | null
  >(null);

  // Seed so opening Edit does not re-translate and overwrite saved packs.
  const latestEnRef = useRef({
    title: initialTranslations.en.title.trim(),
    description: initialTranslations.en.description.trim(),
  });
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentFields = translations[activeLang] || emptyFields();
  const activeLangOption = ADMIN_LANGUAGES.find(l => l.code === activeLang);
  const enTitle = translations.en.title;
  const enDescription = translations.en.description;

  useEffect(() => {
    const trimmedTitle = enTitle.trim();
    const trimmedDescription = enDescription.trim();
    if (
      trimmedTitle === latestEnRef.current.title &&
      trimmedDescription === latestEnRef.current.description
    ) {
      return;
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    if (!trimmedTitle && !trimmedDescription) {
      return;
    }
    debounceTimerRef.current = setTimeout(async () => {
      latestEnRef.current = {
        title: trimmedTitle,
        description: trimmedDescription,
      };
      setTranslating(true);
      try {
        const targetCodes = ADMIN_LANGUAGES.filter(l => l.code !== 'en').map(
          l => l.code,
        );
        const translatedMap = await autoTranslateFields(
          {title: trimmedTitle, description: trimmedDescription},
          targetCodes,
        );
        setTranslations(prev => {
          const next = {...prev};
          targetCodes.forEach(code => {
            if (translatedMap[code]) {
              next[code as AdminSupportedLang] = {
                title: translatedMap[code].title || '',
                description: translatedMap[code].description || '',
              };
            }
          });
          return next;
        });
        setLastAutoTranslatedAt(Date.now());
      } catch {
        // Background translation failures are non-blocking.
      } finally {
        setTranslating(false);
      }
    }, 700);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [enTitle, enDescription]);

  const completedMap = useMemo(() => {
    const map: Partial<Record<AdminSupportedLang, boolean>> = {};
    ADMIN_LANGUAGES.forEach(item => {
      const f = translations[item.code];
      map[item.code] = Boolean(f && f.title.trim().length > 0);
    });
    return map;
  }, [translations]);

  const updateField = (key: keyof ProductLangFields, val: string) => {
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        ...(prev[activeLang] || emptyFields()),
        [key]: val,
      },
    }));
  };

  const copyFromEnglish = () => {
    const en = translations.en;
    if (!en.title.trim() && !en.description.trim()) {
      Alert.alert('English text required', 'Enter English title and description first.');
      return;
    }
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        title: prev[activeLang].title || en.title,
        description: prev[activeLang].description || en.description,
      },
    }));
  };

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
        name: file.fileName || 'seva-item.jpg',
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

  const pickShippedImage = async () => {
    try {
      const picked = await pickAndCropPhotos(1);
      if (!picked.length) {
        return;
      }
      const file = picked[0];
      setUploadingShippedImage(true);
      const formData = new FormData();
      formData.append('image', {
        uri: file.uri,
        type: file.type || 'image/jpeg',
        name: file.fileName || `shipped-${Date.now()}.jpg`,
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-image',
        formData,
        {
          headers: {'Content-Type': 'multipart/form-data'},
        },
      );
      const uploaded =
        response.data?.data?.imageUrl ||
        response.data?.data?.url ||
        response.data?.imageUrl ||
        '';
      if (!uploaded) {
        throw new Error('Server did not return an image URL.');
      }
      setShippedNotifyImageUrl(String(uploaded));
    } catch (err) {
      Alert.alert(
        'Upload failed',
        getApiError(err, 'Could not upload shipped notification photo.'),
      );
    } finally {
      setUploadingShippedImage(false);
    }
  };

  const pickShippedVideo = async () => {
    try {
      const res = await launchImageLibrary({
        mediaType: 'video',
        selectionLimit: 1,
      });
      if (res.didCancel) {
        return;
      }
      const asset = res.assets?.[0];
      if (!asset?.uri) {
        return;
      }
      setUploadingShippedVideo(true);
      const formData = new FormData();
      formData.append('video', {
        uri: asset.uri,
        type: asset.type || 'video/mp4',
        name: asset.fileName || `shipped-${Date.now()}.mp4`,
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-video',
        formData,
        {
          headers: {'Content-Type': 'multipart/form-data'},
        },
      );
      const uploaded =
        response.data?.data?.videoUrl ||
        response.data?.data?.url ||
        response.data?.videoUrl ||
        '';
      if (!uploaded) {
        throw new Error('Server did not return a video URL.');
      }
      setShippedNotifyVideoUrl(String(uploaded));
    } catch (err) {
      Alert.alert(
        'Upload failed',
        getApiError(err, 'Could not upload shipped notification video.'),
      );
    } finally {
      setUploadingShippedVideo(false);
    }
  };

  const save = async () => {
    const primaryTitle =
      translations.en.title.trim() || translations[activeLang].title.trim();
    const primaryDescription =
      translations.en.description.trim() ||
      translations[activeLang].description.trim();

    if (!primaryTitle) {
      Alert.alert('Title required', 'Enter at least an English title.');
      return;
    }
    if (!categoryId) {
      Alert.alert('Missing category', 'Open this screen from Manage items.');
      return;
    }
    setSaving(true);
    try {
      const unlockRaw = japaUnlockCount.replace(/\D/g, '');
      const payload = {
        title: primaryTitle,
        description: primaryDescription,
        imageUrl: imageUrl.trim(),
        inStock,
        showInOrderFilters,
        japaUnlockCount: unlockRaw ? Number(unlockRaw) : 0,
        shippedNotifyTitle: shippedNotifyTitle.trim(),
        shippedNotifyMessage: shippedNotifyMessage.trim(),
        shippedNotifyImageUrl: shippedNotifyImageUrl.trim(),
        shippedNotifyVideoUrl: shippedNotifyVideoUrl.trim(),
        translations,
      };
      if (isEdit) {
        await apiService.put(
          `/admin/seva-hub-products/${encodeURIComponent(existingId)}`,
          payload,
        );
      } else {
        await apiService.post(
          `/admin/seva-hub-categories/${encodeURIComponent(categoryId)}/products`,
          payload,
        );
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert(
        'Save failed',
        getApiError(err, 'Could not save subcategory item.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminScreenLayout
      title={isEdit ? `Edit ${categoryName} item` : `Add ${categoryName} item`}
      tab="AdminDashboard"
      showBack>
      {existingId ? (
        <Text selectable style={styles.idText}>
          Item ID: {existingId}
        </Text>
      ) : null}
      {categoryId ? (
        <Text selectable style={styles.idText}>
          Category ID: {categoryId}
        </Text>
      ) : null}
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

      <AdminLanguageTabs
        activeLang={activeLang}
        onSelectLang={setActiveLang}
        completedMap={completedMap}
        onCopyFromEnglish={copyFromEnglish}
      />

      <View style={styles.langHeaderCard}>
        <View style={styles.langHeaderTop}>
          <View style={styles.langHeaderCopy}>
            <Text style={styles.langHeaderTitle}>
              {activeLang === 'en'
                ? 'English (Primary)'
                : `${activeLangOption?.nativeName} (${activeLangOption?.label})`}
            </Text>
            <Text style={styles.langHeaderHint}>
              {activeLang === 'en'
                ? 'Type here — automatically translates into all 4 other languages.'
                : 'Auto-translated from English. You can edit any words here before saving.'}
            </Text>
          </View>
          {translating ? (
            <View style={styles.translatingBadge}>
              <ActivityIndicator size="small" color={Colors.leafGreen} />
              <Text style={styles.translatingText}>Translating...</Text>
            </View>
          ) : lastAutoTranslatedAt ? (
            <View style={styles.translatedBadge}>
              <Text style={styles.translatedText}>✓ Auto-translated</Text>
            </View>
          ) : null}
        </View>
      </View>

      <Text style={styles.label}>
        Title ({activeLangOption?.nativeName || 'Title'})
      </Text>
      <TextInput
        style={styles.input}
        value={currentFields.title}
        onChangeText={v => updateField('title', v)}
        placeholder={
          activeLang === 'en'
            ? 'e.g. Sacred item name'
            : `Title in ${activeLangOption?.nativeName}`
        }
        placeholderTextColor={Colors.textSecondary}
      />

      <Text style={styles.label}>
        Description ({activeLangOption?.nativeName || 'Description'})
      </Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={currentFields.description}
        onChangeText={v => updateField('description', v)}
        placeholder={
          activeLang === 'en'
            ? 'Short description for devotees'
            : `Description in ${activeLangOption?.nativeName}`
        }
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

      <View style={styles.stockRow}>
        <Text style={styles.label}>Add to Order Filters</Text>
        <Switch
          value={showInOrderFilters}
          onValueChange={setShowInOrderFilters}
          trackColor={{false: '#FCE7F3', true: '#C8E6C9'}}
          thumbColor={showInOrderFilters ? Colors.leafGreen : '#BE185D'}
        />
      </View>

      <Text style={styles.label}>Japa unlock count</Text>
      <Text style={styles.unlockHint}>
        Leave empty so everyone can order. Set a japa target (e.g. 100000) to
        lock this item until the devotee reaches that count.
      </Text>
      <TextInput
        style={styles.input}
        value={japaUnlockCount}
        onChangeText={v => setJapaUnlockCount(v.replace(/[^\d]/g, ''))}
        placeholder="e.g. 100000"
        placeholderTextColor={Colors.textSecondary}
        keyboardType="number-pad"
      />

      <Text style={styles.sectionTitle}>Shipped Notification (optional)</Text>
      <Text style={styles.unlockHint}>
        Sent to the devotee when this item is marked Shipped. Leave empty to use
        the default shipped message, photo, and video.
      </Text>

      <Text style={styles.label}>Notification title</Text>
      <TextInput
        style={styles.input}
        value={shippedNotifyTitle}
        onChangeText={setShippedNotifyTitle}
        placeholder="e.g. Your order has been shipped"
        placeholderTextColor={Colors.textSecondary}
      />

      <Text style={styles.label}>Notification description</Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={shippedNotifyMessage}
        onChangeText={setShippedNotifyMessage}
        placeholder="After you receive it, please send us a photo of you with the item. This helps us confirm delivery. Thank you for your devotion. 🙏"
        placeholderTextColor={Colors.textSecondary}
        multiline
        textAlignVertical="top"
      />

      <Text style={styles.label}>Notification image (optional)</Text>
      <View style={styles.mediaRow}>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void pickShippedImage()}
          disabled={uploadingShippedImage}>
          <Text style={styles.mediaBtnText}>
            {uploadingShippedImage
              ? 'Uploading…'
              : shippedNotifyImageUrl
                ? 'Change image'
                : 'Upload image'}
          </Text>
        </TouchableOpacity>
        {shippedNotifyImageUrl ? (
          <TouchableOpacity
            style={styles.mediaClearBtn}
            onPress={() => setShippedNotifyImageUrl('')}>
            <Text style={styles.mediaClearText}>Remove</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {shippedNotifyImageUrl ? (
        <Image
          source={{uri: resolveMediaUrl(shippedNotifyImageUrl) || undefined}}
          style={styles.notifyPreview}
          resizeMode="cover"
        />
      ) : null}

      <Text style={styles.label}>Notification video (optional)</Text>
      <View style={styles.mediaRow}>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void pickShippedVideo()}
          disabled={uploadingShippedVideo}>
          <Text style={styles.mediaBtnText}>
            {uploadingShippedVideo
              ? 'Uploading…'
              : shippedNotifyVideoUrl
                ? 'Change video'
                : 'Upload video'}
          </Text>
        </TouchableOpacity>
        {shippedNotifyVideoUrl ? (
          <TouchableOpacity
            style={styles.mediaClearBtn}
            onPress={() => setShippedNotifyVideoUrl('')}>
            <Text style={styles.mediaClearText}>Remove</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {shippedNotifyVideoUrl ? (
        <Text style={styles.videoReadyText} numberOfLines={1}>
          Video uploaded ✓
        </Text>
      ) : null}

      <PrimaryButton
        title={saving ? 'SAVING…' : isEdit ? 'SAVE CHANGES' : 'ADD ITEM'}
        onPress={() => void save()}
        disabled={
          saving ||
          uploading ||
          uploadingShippedImage ||
          uploadingShippedVideo ||
          translating
        }
      />
    </AdminScreenLayout>
  );
};

export default AdminSevaCategoryItemEditScreen;

const styles = StyleSheet.create({
  idText: {
    color: Colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  sectionTitle: {
    marginTop: 22,
    marginBottom: 4,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  mediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mediaBtn: {
    flex: 1,
    backgroundColor: Colors.iconBackground,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  mediaBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
  },
  mediaClearBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#FCE7F3',
  },
  mediaClearText: {
    color: '#BE185D',
    fontWeight: '800',
  },
  notifyPreview: {
    marginTop: 10,
    width: 120,
    height: 80,
    borderRadius: 10,
  },
  videoReadyText: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
  unlockHint: {
    marginBottom: 8,
    color: Colors.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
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
  langHeaderCard: {
    marginBottom: 4,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F7F3EA',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  langHeaderTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  langHeaderCopy: {flex: 1},
  langHeaderTitle: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
  langHeaderHint: {
    marginTop: 4,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  translatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#EAF4E2',
  },
  translatingText: {
    color: Colors.leafGreen,
    fontSize: 11,
    fontWeight: '700',
  },
  translatedBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#EAF4E2',
  },
  translatedText: {
    color: Colors.leafGreen,
    fontSize: 11,
    fontWeight: '700',
  },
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
