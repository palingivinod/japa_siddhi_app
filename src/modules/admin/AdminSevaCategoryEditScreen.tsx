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

interface LangFields {
  title: string;
  description: string;
}

const emptyFields = (): LangFields => ({title: '', description: ''});

const defaultTranslations = (): Record<AdminSupportedLang, LangFields> => ({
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
): Record<AdminSupportedLang, LangFields> => {
  const base = defaultTranslations();
  const parsed = parseTranslationsMap<Partial<LangFields>>(raw);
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

const AdminSevaCategoryEditScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const existingId = String(route.params?.id || '').trim();
  const categoryKey = String(
    route.params?.key || route.params?.categoryKey || '',
  ).trim();
  const isEdit = Boolean(existingId);

  const initialTranslations = useMemo(
    () =>
      hydrateTranslations(
        route.params?.translations,
        String(route.params?.name || ''),
        String(route.params?.description || ''),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [activeLang, setActiveLang] = useState<AdminSupportedLang>('en');
  const [translations, setTranslations] = useState(initialTranslations);
  const [imageUrl, setImageUrl] = useState(
    String(route.params?.imageUrl || ''),
  );
  const [inStock, setInStock] = useState(route.params?.inStock !== false);
  const [showInOrderFilters, setShowInOrderFilters] = useState(
    route.params?.showInOrderFilters !== false,
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [lastAutoTranslatedAt, setLastAutoTranslatedAt] = useState<
    number | null
  >(null);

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
        // ignore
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

  const updateField = (key: keyof LangFields, val: string) => {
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
    if (!en.title.trim()) {
      Alert.alert('English name required', 'Enter English category name first.');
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
        name: file.fileName || 'seva-category.jpg',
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
    const primaryTitle =
      translations.en.title.trim() || translations[activeLang].title.trim();
    const primaryDescription =
      translations.en.description.trim() ||
      translations[activeLang].description.trim();
    if (!primaryTitle) {
      Alert.alert('Name required', 'Enter at least an English category name.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: primaryTitle,
        description: primaryDescription,
        imageUrl: imageUrl.trim(),
        inStock,
        showInOrderFilters,
        translations,
      };
      if (isEdit) {
        await apiService.put(
          `/admin/seva-hub-categories/${encodeURIComponent(existingId)}`,
          payload,
        );
      } else {
        await apiService.post('/admin/seva-hub-categories', payload);
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert(
        'Save failed',
        getApiError(err, 'Could not save seva category.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminScreenLayout
      title={isEdit ? 'Edit Seva item' : 'Add Seva item'}
      tab="AdminDashboard"
      showBack>
      {existingId ? (
        <Text selectable style={styles.idText}>
          Category ID: {existingId}
        </Text>
      ) : null}
      {categoryKey ? (
        <Text selectable style={styles.idText}>
          Category Key: {categoryKey}
        </Text>
      ) : null}
      <Text style={styles.hint}>
        This creates a new Seva Hub category. After saving, use Manage items to
        add subcategories (picture, title, description, stock).
      </Text>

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
          <View style={{flex: 1}}>
            <Text style={styles.langHeaderTitle}>
              {activeLang === 'en'
                ? 'English (Primary)'
                : `${activeLangOption?.nativeName} (${activeLangOption?.label})`}
            </Text>
            <Text style={styles.langHeaderHint}>
              {activeLang === 'en'
                ? 'Type here — automatically translates into all 4 other languages.'
                : 'Auto-translated from English. You can edit before saving.'}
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
        Category name ({activeLangOption?.nativeName || 'Name'})
      </Text>
      <TextInput
        style={styles.input}
        value={currentFields.title}
        onChangeText={v => updateField('title', v)}
        placeholder="e.g. Rudraksha"
        placeholderTextColor={Colors.textSecondary}
      />

      <Text style={styles.label}>
        Short description ({activeLangOption?.nativeName || 'Description'})
      </Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={currentFields.description}
        onChangeText={v => updateField('description', v)}
        placeholder="Shown under the Seva Hub tile"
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

      <PrimaryButton
        title={saving ? 'SAVING…' : isEdit ? 'SAVE CHANGES' : 'ADD ITEM'}
        onPress={() => void save()}
        disabled={saving || uploading || translating}
      />
    </AdminScreenLayout>
  );
};

export default AdminSevaCategoryEditScreen;

const styles = StyleSheet.create({
  idText: {
    color: Colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  hint: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
  photoBox: {
    height: 160,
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
  area: {minHeight: 90},
  stockRow: {
    marginTop: 16,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
