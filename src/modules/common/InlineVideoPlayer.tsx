import React, {useMemo} from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  requireNativeComponent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {playIntroVideo} from '../../services/introVideos';
import {resolveMediaUrl} from '../../services/profilePhoto';
import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';

type NativeProps = {
  source: string;
  style?: StyleProp<ViewStyle>;
};

const NativeInlineVideo =
  Platform.OS === 'android'
    ? requireNativeComponent<NativeProps>('InlineVideoView')
    : null;

type Props = {
  uri: string;
  /** Outer height; width fills parent. Default 220. */
  height?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Inline admin/user video: play/pause on the video + fullscreen (native Android).
 * Non-Android falls back to opening the system / native fullscreen player.
 */
const InlineVideoPlayer: React.FC<Props> = ({uri, height = 220, style}) => {
  const resolved = useMemo(() => {
    const raw = String(uri || '').trim();
    // Bundled videos must stay as android.resource:// or bundle://
    if (raw.startsWith('android.resource://') || raw.startsWith('bundle://')) {
      return raw;
    }
    return resolveMediaUrl(raw) || raw;
  }, [uri]);

  if (!resolved) {
    return null;
  }

  if (Platform.OS === 'android' && NativeInlineVideo) {
    return (
      <View style={[styles.wrap, {height}, style]}>
        <NativeInlineVideo source={resolved} style={styles.native} />
      </View>
    );
  }

  return (
    <FallbackTapPlayer uri={resolved} height={height} style={style} />
  );
};

const FallbackTapPlayer: React.FC<{
  uri: string;
  height: number;
  style?: StyleProp<ViewStyle>;
}> = ({uri, height, style}) => {
  const {t} = useLanguage();
  const [busy, setBusy] = React.useState(false);

  const onPlay = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    const ok = await playIntroVideo(uri);
    setBusy(false);
    if (!ok) {
      Alert.alert(t('alertCouldNotPlayVideo'), 'Could not play this video. Check your connection.');
    }
  };

  return (
    <TouchableOpacity
      style={[styles.wrap, styles.fallback, {height}, style]}
      activeOpacity={0.9}
      disabled={busy}
      onPress={() => void onPlay()}
      accessibilityLabel="Play video">
      {busy ? (
        <ActivityIndicator size="small" color={Colors.templeGold} />
      ) : (
        <Text style={styles.fallbackIcon}>▶</Text>
      )}
      <Text style={styles.fallbackLabel}>
        {busy ? 'Opening video…' : 'Tap to play video'}
      </Text>
    </TouchableOpacity>
  );
};

export default InlineVideoPlayer;

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
    marginTop: 10,
  },
  native: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.cream,
    gap: 10,
    paddingHorizontal: 16,
  },
  fallbackIcon: {
    fontSize: 22,
    color: Colors.leafGreen,
  },
  fallbackLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
});
