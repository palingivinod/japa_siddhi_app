import React, {useEffect, useRef, useState} from 'react';
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';

import Colors from '../../../theme/colors';
import {HomeBanner as HomeBannerModel} from '../types/home';

export interface AnnouncementItem {
  id?: number | string;
  title: string;
  subtitle?: string;
}

interface Props {
  banner?: HomeBannerModel;
  onPress?: () => void;
  secondaryButtonText?: string;
  secondaryButtonSubtext?: string;
  onSecondaryPress?: () => void;
  announcements?: AnnouncementItem[] | string[] | string | null;
  announcementText?: string | null;
  /** Tapping the announcement strip (admin banner) opens its detail screen. */
  onAnnouncementPress?: () => void;
  /** Live global japa count shown in the top full-width banner slot when enabled. */
  totalJapaCount?: number | null;
}

/** Share of the banner width used by the two action buttons (middle & bottom). */
const HERO_BUTTON_FRACTION = 0.46;
/** Share of the banner width used by the top full-width counter/announcement card. */
const HERO_TOP_FULL_FRACTION = 0.94;

const HomeBanner: React.FC<Props> = ({
  banner,
  onPress,
  secondaryButtonText,
  secondaryButtonSubtext,
  onSecondaryPress,
  announcements,
  announcementText,
  onAnnouncementPress,
  totalJapaCount,
}) => {
  const bannerSource =
    banner?.imageUrl && banner.imageUrl.trim() !== ''
      ? {uri: banner.imageUrl}
      : require('../../../assets/images/home_banner.jpg');

  const announcementList: string[] = [];
  if (typeof announcementText === 'string' && announcementText.trim()) {
    announcementList.push(announcementText.trim());
  } else if (typeof announcements === 'string' && announcements.trim()) {
    announcementList.push(announcements.trim());
  } else if (Array.isArray(announcements)) {
    announcements.forEach(item => {
      if (typeof item === 'string') {
        if (item.trim()) {
          announcementList.push(item.trim());
        }
      } else if (item && typeof item === 'object') {
        const titleStr = String(item.title || '').trim();
        const subStr = String(item.subtitle || '').trim();
        const full = [titleStr, subStr].filter(Boolean).join(' • ').trim();
        if (full) {
          announcementList.push(full);
        }
      }
    });
  }

  const hasAnnouncements = announcementList.length > 0;
  const announcementTextLine = announcementList[0] || '';
  const targetCount =
    typeof totalJapaCount === 'number' &&
    Number.isFinite(totalJapaCount) &&
    totalJapaCount > 0
      ? Math.round(totalJapaCount)
      : 0;
  const showTotalJapa = !hasAnnouncements && targetCount > 0;
  const hasTopSlot = hasAnnouncements || showTotalJapa;

  // Smooth counter-increment animation when the global japa count loads or grows.
  const [displayCount, setDisplayCount] = useState(targetCount);
  const prevTargetRef = useRef(0);

  useEffect(() => {
    if (!showTotalJapa || targetCount <= 0) {
      prevTargetRef.current = 0;
      setDisplayCount(0);
      return;
    }
    const prev = prevTargetRef.current;
    prevTargetRef.current = targetCount;
    const startVal =
      prev > 0 && prev < targetCount
        ? prev
        : Math.max(0, targetCount - Math.min(60, Math.max(10, Math.round(targetCount * 0.0005))));
    if (startVal >= targetCount) {
      setDisplayCount(targetCount);
      return;
    }
    setDisplayCount(startVal);
    const durationMs = 1100;
    const startedAt = Date.now();
    let frameId: number | null = null;
    const tick = () => {
      const elapsed = Date.now() - startedAt;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startVal + (targetCount - startVal) * eased);
      setDisplayCount(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [showTotalJapa, targetCount]);

  // Center slots on the measured banner width.
  const [boxWidth, setBoxWidth] = useState(0);
  const slotBox: ViewStyle =
    boxWidth > 0
      ? {
          width: boxWidth * HERO_BUTTON_FRACTION,
          left: (boxWidth - boxWidth * HERO_BUTTON_FRACTION) / 2,
        }
      : {
          width: `${HERO_BUTTON_FRACTION * 100}%`,
          left: `${(1 - HERO_BUTTON_FRACTION) * 50}%`,
        };
  const topFullBox: ViewStyle =
    boxWidth > 0
      ? {
          width: boxWidth * HERO_TOP_FULL_FRACTION,
          left: (boxWidth - boxWidth * HERO_TOP_FULL_FRACTION) / 2,
        }
      : {
          width: `${HERO_TOP_FULL_FRACTION * 100}%`,
          left: `${(1 - HERO_TOP_FULL_FRACTION) * 50}%`,
        };

  return (
    <View
      onLayout={e => setBoxWidth(e.nativeEvent.layout.width)}
      style={[
        styles.container,
        hasTopSlot && styles.containerWithAnnouncement,
      ]}>
      <Image source={bannerSource} resizeMode="cover" style={styles.image} />
      <View style={styles.overlay} pointerEvents="box-none">
        {/* Top — full-width global japa counter (or active admin announcement) */}
        {hasAnnouncements ? (
          <View style={[styles.slot, styles.slotTop]} pointerEvents="box-none">
            {onAnnouncementPress ? (
              <TouchableOpacity
                style={[styles.card, styles.cardTopFull]}
                activeOpacity={0.85}
                accessibilityRole="button"
                onPress={onAnnouncementPress}>
                <Text style={styles.cardText}>{announcementTextLine}</Text>
              </TouchableOpacity>
            ) : (
              <View style={[styles.card, styles.cardTopFull]} pointerEvents="none">
                <Text style={styles.cardText}>{announcementTextLine}</Text>
              </View>
            )}
          </View>
        ) : showTotalJapa ? (
          <View style={[styles.slot, styles.slotTop]} pointerEvents="none">
            <View style={[styles.card, styles.cardTopFull, styles.totalCountCard]}>
              <Text
                style={styles.totalCountLabel}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}>
                Current ongoing japa count around world
              </Text>
              <Text style={styles.totalCountNumber} numberOfLines={1}>
                {displayCount.toLocaleString('en-IN')}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Middle — Why Japa Siddhi App */}
        {secondaryButtonText ? (
          <View style={[styles.slot, slotBox, styles.slotMid]} pointerEvents="box-none">
            <TouchableOpacity
              style={[
                styles.card,
                secondaryButtonSubtext ? styles.cardTopTall : null,
              ]}
              activeOpacity={0.85}
              onPress={onSecondaryPress}>
              <Text style={styles.cardText} numberOfLines={1}>
                {secondaryButtonText}
              </Text>
              {secondaryButtonSubtext ? (
                <Text style={styles.cardSubtext} numberOfLines={1}>
                  {secondaryButtonSubtext}
                </Text>
              ) : null}
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Bottom — Start Chanting */}
        <View style={[styles.slot, slotBox, styles.slotBot]} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.85}
            onPress={onPress}>
            <Text style={styles.cardText} numberOfLines={2}>
              {banner?.buttonText || 'Start Japa'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

export default HomeBanner;

const styles = StyleSheet.create({
  container: {
    width: '100%',
    aspectRatio: 1.85,
    maxHeight: 230,
    minHeight: 200,
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 16,
    backgroundColor: Colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  containerWithAnnouncement: {
    aspectRatio: 1.72,
    maxHeight: 245,
    minHeight: 215,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
  slot: {
    position: 'absolute',
    alignItems: 'center',
  },
  slotTop: {top: '4%', left: 0, right: 0, paddingHorizontal: 12},
  slotMid: {top: '38%'},
  slotBot: {bottom: '6%'},
  card: {
    width: '100%',
    height: 36,
    backgroundColor: Colors.cream,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    paddingVertical: 2,
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.3,
    shadowRadius: 3,
  },
  cardTopTall: {
    height: 46,
    paddingVertical: 4,
  },
  cardTopFull: {
    height: undefined,
    borderRadius: 12,
    paddingVertical: 2,
    paddingHorizontal: 6,
    backgroundColor: '#FFFFFF',
  },
  cardText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 13,
    lineHeight: 16,
    includeFontPadding: false,
    textAlign: 'center',
  },
  cardSubtext: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 12,
    lineHeight: 15,
    includeFontPadding: false,
    textAlign: 'center',
    marginTop: 1,
    opacity: 0.85,
  },
  totalCountCard: {
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  totalCountLabel: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  totalCountNumber: {
    color: '#B45309',
    fontWeight: '900',
    fontSize: 17,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 0,
    fontVariant: ['tabular-nums'],
  },
});
