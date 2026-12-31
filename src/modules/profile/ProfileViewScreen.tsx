import React, {useCallback, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import ProfileApi from '../auth/services/profileApi';
import {useLanguage} from '../../i18n/LanguageContext';
import {getStoredUser, updateStoredUser} from '../../services/session';
import {logoutToLogin} from '../../services/logout';
import apiService, {getApiError, isAuthError} from '../../services/apiService';
import {
  pickProfilePhoto,
  resolveMediaUrl,
} from '../../services/profilePhoto';
import {getReadCache, READ_TTL_MS, setReadCache} from '../../services/readCache';
import AppIcon from '../../components/icons/AppIcon';
import Colors from '../../theme/colors';
import ApiErrorPanel from '../common/ApiErrorPanel';
import ScreenLayout from '../common/ScreenLayout';
import MenuCard from '../common/MenuCard';
import {openWebLink} from '../../utils/openWebLink';

const BILVA_PATRA_SITE = 'https://www.bilvapatra.org/';

const ProfileViewScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [profile, setProfile] = useState<any>(null);
  const [achievedMilestone, setAchievedMilestone] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);
  const hasProfileRef = useRef(false);

  const openBilvaSite = async () => {
    try {
      const canOpen = await Linking.canOpenURL(BILVA_PATRA_SITE);
      if (!canOpen) {
        Alert.alert(
          t('alertCouldNotOpenWebsite'),
          'Unable to open the website on this device.',
        );
        return;
      }
      await openWebLink(BILVA_PATRA_SITE);
    } catch {
      Alert.alert(
        t('alertCouldNotOpenWebsite'),
        'Unable to open the website on this device.',
      );
    }
  };

  const logout = () => {
    Alert.alert(
      t('logout') || 'Logout',
      t('logoutConfirmMsg') || 'Do you really want to logout?',
      [
        {
          text: t('cancel') || 'Cancel',
          style: 'cancel',
        },
        {
          text: t('yes') || 'Yes',
          style: 'destructive',
          onPress: async () => {
            await logoutToLogin(navigation);
          },
        },
      ],
    );
  };

  const applyProfile = (data: any, stored?: any) => ({
    userCode:
      data?.userCode ||
      data?.user_code ||
      stored?.userCode ||
      stored?.user_code ||
      (stored?.id ? `BPJS${String(stored.id).padStart(2, '0')}` : null),
    fullName:
      data?.fullName ||
      stored?.fullName ||
      stored?.full_name ||
      t('devotee'),
    mobileNumber:
      data?.mobileNumber ||
      stored?.mobileNumber ||
      stored?.mobile_number ||
      '',
    email: data?.email || stored?.email || '',
    cityName: data?.cityName || stored?.cityName || stored?.city_name || '',
    stateName: data?.stateName || stored?.stateName || stored?.state_name || '',
    countryName:
      data?.countryName || stored?.countryName || stored?.country_name || '',
    preferredLanguageName:
      data?.preferredLanguageName ||
      stored?.preferredLanguageName ||
      stored?.preferred_language_name ||
      '',
    maritalStatus:
      data?.maritalStatus ||
      stored?.maritalStatus ||
      stored?.marital_status ||
      '',
    profilePhoto:
      data?.profilePhoto ||
      stored?.profilePhoto ||
      stored?.profile_photo ||
      stored?.profileImage ||
      null,
  });

  const loadProfile = useCallback(async () => {
    setError('');
    setRawError(null);
    const cached = getReadCache<{profile: any; milestone: string | null}>(
      'profile:view',
    );
    if (cached?.profile && !hasProfileRef.current) {
      setProfile(cached.profile);
      setAchievedMilestone(cached.milestone);
      hasProfileRef.current = true;
      setLoading(false);
    } else if (hasProfileRef.current) {
      setLoading(false);
    } else {
      setLoading(true);
    }

    const stored = await getStoredUser();
    if (stored && !hasProfileRef.current) {
      setProfile(applyProfile(null, stored));
      hasProfileRef.current = true;
      setLoading(false);
    }

    try {
      const [data, milestoneRes] = await Promise.all([
        ProfileApi.getProfile(),
        apiService.get('/japa/milestones').catch(() => null),
      ]);
      const milestone = milestoneRes?.data?.data;
      let nextMilestone: string | null = null;
      if (milestone?.latestTitle) {
        nextMilestone = String(milestone.latestTitle);
      } else if (milestone?.allComplete && milestone?.nextTitle) {
        nextMilestone = String(milestone.nextTitle);
      }
      setAchievedMilestone(nextMilestone);
      if (data) {
        const next = applyProfile(data, stored);
        setProfile(next);
        hasProfileRef.current = true;
        setReadCache(
          'profile:view',
          {profile: next, milestone: nextMilestone},
          READ_TTL_MS,
        );
        await updateStoredUser(data);
        return;
      }
      if (!stored) {
        throw new Error('Profile not found');
      }
    } catch (err: any) {
      if (isAuthError(err)) {
        setRawError(err);
        setError(getApiError(err, t('pleaseLoginAgain')));
        return;
      }
      if (!stored) {
        setProfile({fullName: t('devotee')});
      }
    } finally {
      setLoading(false);
    }
  }, [t]);

  const changePhoto = async () => {
    if (uploading) {
      return;
    }
    try {
      const picked = await pickProfilePhoto({
        title: t('changePhoto'),
        camera: t('photoFromCamera'),
        gallery: t('photoFromGallery'),
        cancel: t('cancel'),
      });
      if (!picked) {
        return;
      }
      setUploading(true);
      setProfile((prev: any) => ({
        ...(prev || {}),
        profilePhoto: picked.uri,
      }));
      const updated = await ProfileApi.uploadPhoto(picked);
      if (updated) {
        setProfile((prev: any) => applyProfile(updated, prev));
        await updateStoredUser(updated);
      }
    } catch (err: any) {
      const code = String(err?.message || '');
      if (code === 'permission') {
        Alert.alert(t('alertPhotoPermission'), t('photoPermissionDenied'));
      } else if (code === 'camera_unavailable') {
        Alert.alert(t('alertCameraUnavailable'), t('cameraUnavailable'));
      } else if (code === 'native_module_missing') {
        Alert.alert(t('alertCouldNotPickPhoto'), t('photoPickerNeedsRebuild'));
      } else {
        Alert.alert(
          t('alertCouldNotUpdatePhoto'),
          getApiError(err, t('photoUpdateFailed')),
        );
      }
      loadProfile();
    } finally {
      setUploading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile]),
  );

  const photoUri = resolveMediaUrl(profile?.profilePhoto);

  return (
    <ScreenLayout title="My Profile" tab="Profile">
      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}
      {error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={loadProfile} />
      ) : null}
      <TouchableOpacity
        style={styles.avatarWrap}
        onPress={changePhoto}
        disabled={uploading}
        accessibilityRole="button"
        accessibilityLabel={t('changePhoto')}>
        <View style={styles.avatar}>
          {photoUri ? (
            <Image source={{uri: photoUri}} style={styles.avatarImage} />
          ) : (
            <Image
              source={require('../../assets/images/profile.webp')}
              style={styles.avatarImage}
            />
          )}
          {uploading ? (
            <View style={styles.avatarBusy}>
              <ActivityIndicator color={Colors.white} />
            </View>
          ) : null}
        </View>
        <View style={styles.cameraBadge}>
          <AppIcon name="camera" size={14} color={Colors.sacredBrown} />
        </View>
      </TouchableOpacity>
      <Text style={styles.name}>{profile?.fullName || t('devoteeName')}</Text>
      {profile?.userCode ? (
        <View style={styles.userCodeBadge}>
          <Text style={styles.userCodeLabel}>{t('userId') || 'Devotee ID'}</Text>
          <Text style={styles.userCodeValue}>{profile.userCode}</Text>
        </View>
      ) : null}
      {achievedMilestone ? (
        <TouchableOpacity
          style={styles.milestoneBadge}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('MilestoneNotifications')}>
          <Text style={styles.milestoneLabel}>{t('achievedMilestone')}</Text>
          <Text style={styles.milestoneValue}>{achievedMilestone}</Text>
        </TouchableOpacity>
      ) : null}
      <MenuCard
        icon="personalProfile"
        title={t('personalProfile')}
        onPress={() => navigation.navigate('PersonalDetails', {profile})}
      />
      <MenuCard
        emoji="🖼️"
        title={t('galary')}
        subtitle={t('galleryProfileSub')}
        onPress={() => navigation.navigate('Gallery')}
      />
      <MenuCard
        emoji="☑️"
        title={t('calTitle')}
        subtitle={t('calProfileSub')}
        onPress={() => navigation.navigate('Calendar')}
      />
      <MenuCard
        icon="notificationsPhoto"
        title={t('notifications')}
        onPress={() => navigation.navigate('Notifications')}
      />
      <MenuCard
        emoji="📍"
        title={t('savedAddresses') || 'Saved Addresses'}
        onPress={() => navigation.navigate('AddAddress')}
      />
      <MenuCard
        icon="trophy"
        title={t('japaMilestones')}
        onPress={() => navigation.navigate('MilestoneNotifications')}
      />
      <MenuCard
        icon="orderHistory"
        title={t('orderHistory')}
        onPress={() => navigation.navigate('Orders')}
      />
      <MenuCard
        emoji="📜"
        title={t('transactionHistory')}
        subtitle={t('transactionHistorySub')}
        onPress={() => navigation.navigate('TransactionHistory')}
      />
      <MenuCard
        icon="feedback"
        title={t('feedback')}
        onPress={() => navigation.navigate('Feedback')}
      />
      <MenuCard
        icon="settingsPhoto"
        title={t('settings')}
        onPress={() => navigation.navigate('Settings')}
      />
      <TouchableOpacity
        style={styles.visitCard}
        onPress={openBilvaSite}
        activeOpacity={0.85}
        accessibilityRole="link"
        accessibilityLabel={t('visitOurSite') || 'Visit our site'}>
        <View style={styles.visitLogoWrap}>
          <Image
            source={require('../../assets/images/login_logo.webp')}
            style={styles.visitLogo}
            resizeMode="contain"
          />
        </View>
        <View style={styles.visitCopy}>
          <Text style={styles.visitTitle}>
            {t('visitOurSite') || 'Visit our site'}
          </Text>
          <Text style={styles.visitSub}>bilvapatra.org</Text>
        </View>
        <Text style={styles.visitChevron}>›</Text>
      </TouchableOpacity>
      <MenuCard icon="logoutDoor" title={t('logout')} onPress={logout} />
    </ScreenLayout>
  );
};

export default ProfileViewScreen;

const styles = StyleSheet.create({
  avatarWrap: {
    alignSelf: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 2,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarBusy: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#00000066',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.sacredBrown,
  },
  name: {
    textAlign: 'center',
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 4,
    includeFontPadding: true,
  },
  userCodeBadge: {
    alignSelf: 'center',
    backgroundColor: '#FFF5E4',
    borderColor: Colors.templeGold,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 22,
    paddingVertical: 8,
    marginBottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.templeGold,
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 2},
    elevation: 2,
  },
  userCodeLabel: {
    color: Colors.leafGreen,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 2,
    includeFontPadding: true,
  },
  userCodeValue: {
    color: Colors.sacredBrown,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
    letterSpacing: 1.5,
    includeFontPadding: true,
  },
  milestoneBadge: {
    alignSelf: 'center',
    backgroundColor: Colors.iconBackground,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginBottom: 18,
    alignItems: 'center',
    minWidth: 180,
  },
  milestoneLabel: {
    color: Colors.leafGreen,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  milestoneValue: {
    marginTop: 4,
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  visitCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    flexDirection: 'row',
    alignItems: 'center',
  },
  visitLogoWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    overflow: 'hidden',
  },
  visitLogo: {
    width: 40,
    height: 40,
  },
  visitCopy: {
    flex: 1,
  },
  visitTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 22,
  },
  visitSub: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.leafGreen,
  },
  visitChevron: {
    fontSize: 28,
    color: Colors.templeGold,
    fontWeight: '300',
    marginLeft: 4,
  },
});
