import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {dismissKeyboardThen} from '../../utils/keyboard';
import DatePickerModal from '../common/DatePickerModal';
import PrimaryButton from '../common/PrimaryButton';
import apiService, {getApiError} from '../../services/apiService';
import {pickProfilePhoto} from '../../services/profilePhoto';
import {autoTranslateFields} from '../../services/translationService';
import AdminScreenLayout from './AdminScreenLayout';
import {formatAdminLocalDate} from './adminDateDisplay';
import AdminLanguageTabs, {
  ADMIN_LANGUAGES,
  AdminSupportedLang,
} from './components/AdminLanguageTabs';
import {parseTranslationsMap} from '../../utils/localizedContent';

type RewardOption = {
  id: string;
  name: string;
  description?: string;
};

interface ChallengeLangFields {
  title: string;
  description: string;
  mantra: string;
}

const emptyFields = (): ChallengeLangFields => ({
  title: '',
  description: '',
  mantra: '',
});

const defaultTranslations = (): Record<AdminSupportedLang, ChallengeLangFields> => ({
  en: emptyFields(),
  te: emptyFields(),
  hi: emptyFields(),
  ta: emptyFields(),
  kn: emptyFields(),
});

const Field = ({
  label,
  value,
  onChangeText,
  placeholder = 'Enter here',
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) => (
  <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={[styles.input, multiline && styles.inputMultiline]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.placeholder}
      multiline={multiline}
      textAlignVertical={multiline ? 'top' : 'center'}
    />
  </View>
);

const mantraFromReward = (rewardName?: string) => {
  const value = String(rewardName || '')
    .replace(/\s*Certificate$/i, '')
    .trim();
  if (!value || value.toLowerCase() === 'certificate') {
    return '';
  }
  return value;
};

const toYmd = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const parseDateValue = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw) {
    return null;
  }
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const slash = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (slash) {
    const date = new Date(
      Number(slash[3]),
      Number(slash[2]) - 1,
      Number(slash[1]),
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDisplayDate = (date: Date | null) => {
  if (!date) {
    return 'Select date';
  }
  return formatAdminLocalDate(date);
};

const AdminChallengeCreateScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const editId = String(route.params?.id || '').trim();
  const isEdit = Boolean(editId);

  const [activeLang, setActiveLang] = useState<AdminSupportedLang>('en');
  const [translations, setTranslations] = useState<
    Record<AdminSupportedLang, ChallengeLangFields>
  >(defaultTranslations);

  const [target, setTarget] = useState(() => {
    const initial = Number(route.params?.targetValue || route.params?.target || 0);
    return initial > 0 ? String(initial) : '';
  });
  const [startDate, setStartDate] = useState<Date | null>(
    () => parseDateValue(route.params?.startDate) || new Date(),
  );
  const [endDate, setEndDate] = useState<Date | null>(() => {
    const parsed = parseDateValue(route.params?.endDate);
    if (parsed) {
      return parsed;
    }
    const next = new Date();
    next.setDate(next.getDate() + 30);
    return next;
  });
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit && !route.params?.title);
  const [translating, setTranslating] = useState(false);
  const [lastAutoTranslatedAt, setLastAutoTranslatedAt] = useState<number | null>(
    null,
  );
  const [rewards, setRewards] = useState<RewardOption[]>([]);
  const [selectedRewardIds, setSelectedRewardIds] = useState<string[]>(() =>
    Array.isArray(route.params?.rewardIds)
      ? route.params.rewardIds.map((id: any) => String(id)).filter(Boolean)
      : [],
  );
  const [showRewardPicker, setShowRewardPicker] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customImage, setCustomImage] = useState<{
    uri: string;
    type?: string;
    fileName?: string;
  } | null>(null);
  const [savingCustom, setSavingCustom] = useState(false);
  const latestEnRef = useRef({title: '', description: '', mantra: ''});
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipAutoTranslateRef = useRef(isEdit);

  const selectedRewardNames = useMemo(() => {
    const map = new Map(rewards.map(item => [item.id, item.name]));
    return selectedRewardIds
      .map(id => map.get(id) || '')
      .filter(Boolean)
      .join(' · ');
  }, [rewards, selectedRewardIds]);

  const toggleReward = (id: string) => {
    setSelectedRewardIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id],
    );
  };

  const loadRewards = async () => {
    try {
      const response = await apiService.get('/admin/rewards');
      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      setRewards(
        rows.map((row: any) => ({
          id: String(row.id),
          name: String(row.name || row.title || ''),
          description: String(row.description || ''),
        })),
      );
    } catch {
      setRewards([]);
    }
  };

  useEffect(() => {
    void loadRewards();
  }, []);

  useEffect(() => {
    if (route.params?.title) {
      const parsedTrans = parseTranslationsMap<ChallengeLangFields>(
        route.params.translations,
      );
      const nextTrans = defaultTranslations();
      ADMIN_LANGUAGES.forEach(item => {
        const raw = parsedTrans[item.code];
        if (raw) {
          nextTrans[item.code] = {
            title: String(raw.title || ''),
            description: String(raw.description || ''),
            mantra: String(raw.mantra || ''),
          };
        }
      });
      if (!nextTrans.en.title) {
        nextTrans.en = {
          title: String(route.params.title || ''),
          description: String(
            route.params.description || route.params.detail || '',
          ),
          mantra: String(
            route.params.mantra ||
              mantraFromReward(route.params.rewardName) ||
              '',
          ),
        };
      }
      setTranslations(nextTrans);
      latestEnRef.current = {
        title: nextTrans.en.title,
        description: nextTrans.en.description,
        mantra: nextTrans.en.mantra,
      };
      skipAutoTranslateRef.current = true;
    }
  }, [route.params]);

  useEffect(() => {
    if (!isEdit || route.params?.title) {
      return;
    }
    let alive = true;
    setLoading(true);
    apiService
      .get('/admin/challenges')
      .then(response => {
        if (!alive) {
          return;
        }
        const rows = Array.isArray(response.data?.data)
          ? response.data.data
          : [];
        const match = rows.find((row: any) => String(row.id) === editId);
        if (!match) {
          Alert.alert('Challenge not found', 'Challenge could not be loaded.');
          return;
        }

        const parsedTrans = parseTranslationsMap<ChallengeLangFields>(
          match.translations,
        );
        const nextTrans = defaultTranslations();
        ADMIN_LANGUAGES.forEach(item => {
          const raw = parsedTrans[item.code];
          if (raw) {
            nextTrans[item.code] = {
              title: String(raw.title || ''),
              description: String(raw.description || ''),
              mantra: String(raw.mantra || ''),
            };
          }
        });
        if (!nextTrans.en.title) {
          nextTrans.en = {
            title: String(match.title || ''),
            description: String(match.description || match.detail || ''),
            mantra: mantraFromReward(match.rewardName),
          };
        }
        setTranslations(nextTrans);
        latestEnRef.current = {
          title: nextTrans.en.title,
          description: nextTrans.en.description,
          mantra: nextTrans.en.mantra,
        };
        skipAutoTranslateRef.current = true;
        setTarget(Number(match.targetValue) > 0 ? String(match.targetValue) : '');
        setStartDate(parseDateValue(match.startDate) || new Date());
        setEndDate(
          parseDateValue(match.endDate) ||
            (() => {
              const next = new Date();
              next.setDate(next.getDate() + 30);
              return next;
            })(),
        );
        if (Array.isArray(match.rewardIds)) {
          setSelectedRewardIds(
            match.rewardIds.map((id: any) => String(id)).filter(Boolean),
          );
        }
      })
      .catch(err => {
        Alert.alert(
          'Load failed',
          getApiError(err, 'Could not load challenge.'),
        );
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [editId, isEdit, route.params?.title]);

  const currentFields = translations[activeLang] || emptyFields();

  const updateField = (key: keyof ChallengeLangFields, val: string) => {
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        ...(prev[activeLang] || emptyFields()),
        [key]: val,
      },
    }));
  };

  const enTitle = translations.en.title;
  const enDescription = translations.en.description;
  const enMantra = translations.en.mantra;

  useEffect(() => {
    const trimmed = {
      title: enTitle.trim(),
      description: enDescription.trim(),
      mantra: enMantra.trim(),
    };
    if (
      trimmed.title === latestEnRef.current.title &&
      trimmed.description === latestEnRef.current.description &&
      trimmed.mantra === latestEnRef.current.mantra
    ) {
      return;
    }
    if (skipAutoTranslateRef.current) {
      skipAutoTranslateRef.current = false;
      latestEnRef.current = trimmed;
      return;
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    if (!trimmed.title && !trimmed.description && !trimmed.mantra) {
      return;
    }
    debounceTimerRef.current = setTimeout(async () => {
      latestEnRef.current = trimmed;
      setTranslating(true);
      try {
        const targetCodes = ADMIN_LANGUAGES.filter(l => l.code !== 'en').map(
          l => l.code,
        );
        const translatedMap = await autoTranslateFields(trimmed, targetCodes);
        setTranslations(prev => {
          const next = {...prev};
          targetCodes.forEach(code => {
            if (translatedMap[code]) {
              next[code as AdminSupportedLang] = {
                title: translatedMap[code].title || '',
                description: translatedMap[code].description || '',
                mantra: translatedMap[code].mantra || '',
              };
            }
          });
          return next;
        });
        setLastAutoTranslatedAt(Date.now());
      } catch {
        // ignore network translation failures
      } finally {
        setTranslating(false);
      }
    }, 700);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [enTitle, enDescription, enMantra]);

  const completedMap = useMemo(() => {
    const map: Partial<Record<AdminSupportedLang, boolean>> = {};
    ADMIN_LANGUAGES.forEach(item => {
      const f = translations[item.code];
      map[item.code] = Boolean(f && f.title.trim().length > 0);
    });
    return map;
  }, [translations]);

  const copyFromEnglish = () => {
    const en = translations.en;
    if (!en.title.trim()) {
      Alert.alert('English title required', 'Enter English challenge title first.');
      return;
    }
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        title: prev[activeLang].title || en.title,
        description: prev[activeLang].description || en.description,
        mantra: prev[activeLang].mantra || en.mantra,
      },
    }));
  };

  const onStartChange = (selected: Date) => {
    setStartDate(selected);
    if (endDate && selected > endDate) {
      setEndDate(selected);
    }
    setShowStartPicker(false);
  };

  const onEndChange = (selected: Date) => {
    setEndDate(selected);
    setShowEndPicker(false);
  };

  const pickCustomImage = async () => {
    try {
      const picked = await pickProfilePhoto({
        title: 'Reward image',
        camera: 'Camera',
        gallery: 'Gallery',
        cancel: 'Cancel',
      });
      if (!picked?.uri) {
        return;
      }
      setCustomImage({
        uri: picked.uri,
        type: picked.type || 'image/jpeg',
        fileName: picked.fileName || 'reward.jpg',
      });
    } catch (err) {
      Alert.alert(
        'Could not pick image',
        getApiError(err, 'Could not pick reward image.'),
      );
    }
  };

  const saveCustomReward = async () => {
    const name = customName.trim();
    const description = customDescription.trim();
    if (name.length < 2) {
      Alert.alert('Reward name required', 'Enter a custom reward name.');
      return;
    }
    if (!description) {
      Alert.alert('Description required', 'Enter a description for the custom reward.');
      return;
    }
    setSavingCustom(true);
    try {
      const response = await apiService.post('/admin/rewards', {
        name,
        title: name,
        description,
        eligibilityCriteria: 1,
        unlockMode: 'fixed',
        active: true,
        notifyUsers: false,
      });
      const createdId = String(
        response.data?.data?.id || response.data?.data?.rewardId || '',
      );
      if (createdId && customImage?.uri) {
        try {
          const formData = new FormData();
          formData.append('image', {
            uri: customImage.uri,
            type: customImage.type || 'image/jpeg',
            name: customImage.fileName || 'reward.jpg',
          } as any);
          await apiService.post(`/admin/rewards/${createdId}/image`, formData);
        } catch {
          // Image can be added later from Rewards.
        }
      }
      await loadRewards();
      if (createdId) {
        setSelectedRewardIds(prev =>
          prev.includes(createdId) ? prev : [...prev, createdId],
        );
      }
      setCustomName('');
      setCustomDescription('');
      setCustomImage(null);
      setAddingCustom(false);
      Alert.alert(
        'Reward added',
        createdId
          ? `“${name}” added and selected for this challenge.`
          : `“${name}” added.`,
      );
    } catch (err) {
      Alert.alert(
        'Could not add reward',
        getApiError(err, 'Could not create custom reward.'),
      );
    } finally {
      setSavingCustom(false);
    }
  };

  const save = async () => {
    const primaryTitle =
      translations.en.title.trim() || translations[activeLang].title.trim();
    if (!primaryTitle) {
      Alert.alert('Challenge name required', 'Enter at least an English or primary Challenge Name.');
      return;
    }
    if (!startDate || !endDate) {
      Alert.alert('Dates required', 'Select start and end dates.');
      return;
    }
    if (toYmd(endDate) < toYmd(startDate)) {
      Alert.alert('Invalid dates', 'End date must be on or after start date.');
      return;
    }
    if (selectedRewardIds.length === 0) {
      Alert.alert(
        'Rewards required',
        'Select at least one reward (or add a custom reward).',
      );
      return;
    }
    setSaving(true);
    try {
      const rewardIds = selectedRewardIds
        .map(id => Number(id))
        .filter(id => id > 0);
      const payload = {
        title: primaryTitle,
        description:
          translations.en.description.trim() ||
          translations[activeLang].description.trim(),
        mantra:
          translations.en.mantra.trim() ||
          translations[activeLang].mantra.trim(),
        target,
        startDate: toYmd(startDate),
        endDate: toYmd(endDate),
        translations: JSON.stringify(translations),
        rewardIds,
        rewardName: selectedRewardNames || undefined,
      };
      if (isEdit) {
        await apiService.put(`/admin/challenges/${editId}`, payload);
        Alert.alert('Challenge updated', 'Changes and multilingual translations saved.', [
          {
            text: 'View challenges',
            onPress: () => navigation.navigate('AdminChallenges'),
          },
          {text: 'OK', onPress: () => navigation.goBack()},
        ]);
      } else {
        const response = await apiService.post('/admin/challenges', payload);
        const notify = response?.data?.notify;
        const inbox = Number(notify?.inboxCreated ?? 0);
        const recipients = Number(notify?.recipientCount ?? 0);
        const pushSent = Number(notify?.pushSent ?? 0);
        const pushSkipped = String(notify?.pushSkipped || '').trim();
        const notifyError = String(notify?.error || '').trim();
        let notifyLine = '';
        if (notifyError) {
          notifyLine = `\n\nNotify failed: ${notifyError}`;
        } else if (notify) {
          notifyLine = `\n\nDevotee alerts: ${inbox}/${recipients} inbox`;
          if (pushSent > 0) {
            notifyLine += `, ${pushSent} push popup(s)`;
          } else if (pushSkipped) {
            notifyLine += `\nPush skipped: ${pushSkipped}`;
          } else {
            notifyLine += '\nNo push (no FCM tokens or quiet hours)';
          }
          notifyLine +=
            '\n\nCheck Notifications on a devotee login (not admin).';
        } else {
          notifyLine =
            '\n\nServer did not return notify status. Redeploy backend, then create again.';
        }
        Alert.alert(
          'Challenge created',
          `Challenge created with 5-language translation support.${notifyLine}`,
          [
            {
              text: 'View challenges',
              onPress: () => navigation.navigate('AdminChallenges'),
            },
            {text: 'OK', onPress: () => navigation.goBack()},
          ],
        );
      }
    } catch (err) {
      Alert.alert(
        isEdit ? 'Update failed' : 'Create failed',
        getApiError(
          err,
          isEdit
            ? 'Could not update challenge.'
            : 'Could not create challenge.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const activeLangOption = ADMIN_LANGUAGES.find(l => l.code === activeLang);

  return (
    <AdminScreenLayout
      title={isEdit ? 'Edit Challenge' : 'Challenge Creation'}
      tab="AdminDashboard"
      showBack>
      <Text style={styles.heading}>
        {isEdit ? 'Edit Challenge' : 'Challenge Creation'}
      </Text>
      <Text style={styles.sub}>
        Type in English, and it automatically translates into Telugu, Hindi, Tamil,
        and Kannada. You can switch tabs to review or edit anytime.
      </Text>

      {loading ? (
        <Text style={styles.sub}>Loading challenge...</Text>
      ) : (
        <>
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
                    : `Auto-translated from English. You can edit any words here before saving.`}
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

          <Field
            label={`Challenge Name (${activeLangOption?.nativeName || 'Name'})`}
            value={currentFields.title}
            onChangeText={v => updateField('title', v)}
            placeholder={
              activeLang === 'en'
                ? 'e.g. Navaratri 108 Challenge'
                : `Challenge name in ${activeLangOption?.nativeName}`
            }
          />
          <Field
            label="Description / Instructions"
            value={currentFields.description}
            onChangeText={v => updateField('description', v)}
            placeholder={
              activeLang === 'en'
                ? 'e.g. Complete 108 chants daily during Navaratri'
                : `Description in ${activeLangOption?.nativeName}`
            }
            multiline
          />
          <Field
            label="Mantra Hint / Focus"
            value={currentFields.mantra}
            onChangeText={v => updateField('mantra', v)}
            placeholder={
              activeLang === 'en'
                ? 'e.g. Durga Mantra / Gayatri Mantra'
                : `Mantra name in ${activeLangOption?.nativeName}`
            }
          />

          <View style={styles.divider} />

          <Text style={styles.sectionHeading}>Schedule & Targets</Text>

          <Field
            label="Target Count"
            value={target}
            onChangeText={setTarget}
            placeholder="Optional"
          />

          <View style={styles.field}>
            <Text style={styles.label}>Start Date</Text>
            <TouchableOpacity
              style={styles.input}
              onPress={() => {
                dismissKeyboardThen(() => {
                  setShowEndPicker(false);
                  setShowStartPicker(true);
                });
              }}
              activeOpacity={0.8}>
              <Text
                style={[
                  styles.dateText,
                  !startDate ? styles.placeholder : null,
                ]}>
                {formatDisplayDate(startDate)}
              </Text>
            </TouchableOpacity>
            <DatePickerModal
              visible={showStartPicker}
              value={startDate || new Date()}
              onCancel={() => setShowStartPicker(false)}
              onConfirm={onStartChange}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>End Date</Text>
            <TouchableOpacity
              style={styles.input}
              onPress={() => {
                dismissKeyboardThen(() => {
                  setShowStartPicker(false);
                  setShowEndPicker(true);
                });
              }}
              activeOpacity={0.8}>
              <Text
                style={[styles.dateText, !endDate ? styles.placeholder : null]}>
                {formatDisplayDate(endDate)}
              </Text>
            </TouchableOpacity>
            <DatePickerModal
              visible={showEndPicker}
              value={endDate || startDate || new Date()}
              minimumDate={startDate || undefined}
              onCancel={() => setShowEndPicker(false)}
              onConfirm={onEndChange}
            />
          </View>

          <View style={styles.divider} />
          <Text style={styles.sectionHeading}>Rewards</Text>
          <Text style={styles.rewardHint}>
            Devotees can claim only one — after they choose or order, other
            rewards stay locked.
          </Text>
          <View style={styles.rewardActions}>
            <TouchableOpacity
              style={[
                styles.rewardActionBtn,
                showRewardPicker && styles.rewardActionBtnOn,
              ]}
              onPress={() => {
                setShowRewardPicker(current => !current);
                if (!showRewardPicker) {
                  setAddingCustom(false);
                }
              }}>
              <Text
                style={[
                  styles.rewardActionText,
                  showRewardPicker && styles.rewardActionTextOn,
                ]}>
                {showRewardPicker
                  ? 'Hide reward list'
                  : selectedRewardIds.length
                    ? `Select rewards (${selectedRewardIds.length})`
                    : 'Select rewards'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.rewardActionBtn,
                addingCustom && styles.rewardActionBtnOn,
              ]}
              onPress={() => {
                setAddingCustom(current => !current);
                if (!addingCustom) {
                  setShowRewardPicker(false);
                }
              }}>
              <Text
                style={[
                  styles.rewardActionText,
                  addingCustom && styles.rewardActionTextOn,
                ]}>
                {addingCustom ? 'Hide custom reward' : '+ New custom reward'}
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.selectedRewards}>
            {selectedRewardNames
              ? `Selected: ${selectedRewardNames}`
              : 'No rewards selected yet.'}
          </Text>

          {showRewardPicker ? (
            <View style={styles.rewardPicker}>
              {rewards.length === 0 ? (
                <Text style={styles.rewardHint}>No catalog rewards yet.</Text>
              ) : (
                rewards.map(reward => {
                  const checked = selectedRewardIds.includes(reward.id);
                  return (
                    <TouchableOpacity
                      key={reward.id}
                      style={[
                        styles.rewardChip,
                        checked && styles.rewardChipOn,
                      ]}
                      onPress={() => toggleReward(reward.id)}
                      activeOpacity={0.85}>
                      <Text
                        style={[
                          styles.rewardChipTitle,
                          checked && styles.rewardChipTitleOn,
                        ]}>
                        {checked ? '✓ ' : ''}
                        {reward.name}
                      </Text>
                      {reward.description ? (
                        <Text
                          style={[
                            styles.rewardChipMeta,
                            checked && styles.rewardChipMetaOn,
                          ]}
                          numberOfLines={2}>
                          {reward.description}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
              <TouchableOpacity
                style={styles.doneBtn}
                onPress={() => setShowRewardPicker(false)}>
                <Text style={styles.doneBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {addingCustom ? (
            <View style={styles.customCard}>
              <Text style={styles.customTitle}>New custom reward</Text>
              <Text style={styles.rewardHint}>
                Saved into Rewards for users, then auto-selected on this
                challenge.
              </Text>
              <Field
                label="Reward name"
                value={customName}
                onChangeText={setCustomName}
                placeholder="e.g. Temple Prasad Box"
              />
              <Field
                label="Description"
                value={customDescription}
                onChangeText={setCustomDescription}
                placeholder="Short description shown to devotees"
                multiline
              />
              <View style={styles.rewardActions}>
                <TouchableOpacity
                  style={styles.rewardActionBtn}
                  onPress={() => void pickCustomImage()}
                  disabled={savingCustom}>
                  <Text style={styles.rewardActionText}>
                    {customImage ? 'Photo ✓' : 'Upload photo'}
                  </Text>
                </TouchableOpacity>
                {customImage ? (
                  <TouchableOpacity onPress={() => setCustomImage(null)}>
                    <Text style={styles.clearImage}>Remove photo</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.doneBtn}
                disabled={savingCustom}
                onPress={() => void saveCustomReward()}>
                <Text style={styles.doneBtnText}>
                  {savingCustom ? 'Saving…' : 'Add custom reward'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <PrimaryButton
            title={
              saving
                ? isEdit
                  ? 'SAVING...'
                  : 'CREATING...'
                : isEdit
                  ? 'SAVE CHANGES'
                  : 'CREATE CHALLENGE'
            }
            onPress={save}
            disabled={saving || loading || savingCustom}
          />
        </>
      )}
    </AdminScreenLayout>
  );
};

export default AdminChallengeCreateScreen;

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
    fontSize: 14,
    lineHeight: 20,
  },
  langHeaderCard: {
    backgroundColor: '#F7FAF4',
    borderWidth: 1,
    borderColor: '#E2EBDC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  langHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langHeaderCopy: {
    flex: 1,
    marginRight: 8,
  },
  translatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F3E4',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  translatingText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
    marginLeft: 6,
  },
  translatedBadge: {
    backgroundColor: '#EDF7E9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  translatedText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  langHeaderTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  langHeaderHint: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.cardBorder,
    marginVertical: 16,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 12,
  },
  field: {marginBottom: 14},
  label: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 8,
    fontSize: 14,
  },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    backgroundColor: Colors.white,
    paddingHorizontal: 16,
    fontSize: 16,
    color: Colors.textPrimary,
    justifyContent: 'center',
  },
  inputMultiline: {
    minHeight: 80,
    paddingVertical: 12,
  },
  dateText: {
    fontSize: 16,
    color: Colors.textPrimary,
  },
  placeholder: {
    color: Colors.placeholder,
  },
  rewardHint: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  rewardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  rewardActionBtn: {
    borderWidth: 1,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.white,
  },
  rewardActionBtnOn: {
    backgroundColor: Colors.sacredBrown,
  },
  rewardActionText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 13,
  },
  rewardActionTextOn: {
    color: Colors.white,
  },
  selectedRewards: {
    color: Colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
    lineHeight: 18,
  },
  rewardPicker: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    backgroundColor: Colors.white,
    padding: 12,
    marginBottom: 14,
  },
  rewardChip: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    backgroundColor: '#FAFAF7',
  },
  rewardChipOn: {
    borderColor: Colors.sacredBrown,
    backgroundColor: '#F4EEE6',
  },
  rewardChipTitle: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
  rewardChipTitleOn: {
    color: Colors.sacredBrown,
  },
  rewardChipMeta: {
    marginTop: 4,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  rewardChipMetaOn: {
    color: Colors.textSecondary,
  },
  doneBtn: {
    marginTop: 4,
    alignSelf: 'flex-start',
    backgroundColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  doneBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
  },
  customCard: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    backgroundColor: '#F7FAF4',
    padding: 12,
    marginBottom: 16,
  },
  customTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 4,
  },
  clearImage: {
    color: Colors.textSecondary,
    fontWeight: '700',
    alignSelf: 'center',
    paddingVertical: 10,
  },
});
