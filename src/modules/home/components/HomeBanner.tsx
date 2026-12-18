import React, {useState} from 'react';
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
  /** Live global japa count shown in the bottom banner slot when enabled. */
  totalJapaCount?: number | null;
}

/** Share of the banner width used by every hero button (all three equal). */
const HERO_BUTTON_FRACTION = 0.46;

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
  const showTotalJapa =
    !hasAnnouncements &&
    typeof totalJapaCount === 'number' &&
    Number.isFinite(totalJapaCount) &&
    totalJapaCount > 0;
  const hasBottomSlot = hasAnnouncements || showTotalJapa;

  // Buttons are centered on the measured banner width, so all three share
  // one width and sit exactly in the middle of the image.
  const [boxWidth, setBoxWidth] = useState(0);
  const slotBox: ViewStyle =
    boxWidth > 0
      ? {
          width: boxWidth * HERO_BUTTON_FRACTION,
          left: (boxWidth - boxWidth * HERO_BUTTON_FRACTION) / 2,
        }
      : {width: `${HERO_BUTTON_FRACTION * 100}%`, left: `${(1 - HERO_BUTTON_FRACTION) * 50}%`};

  return (
    <View
      onLayout={e => setBoxWidth(e.nativeEvent.layout.width)}
      style={[
        styles.container,
        hasBottomSlot && styles.containerWithAnnouncement,
      ]}>
      <Image source={bannerSource} resizeMode="cover" style={styles.image} />
      <View style={styles.overlay} pointerEvents="box-none">
        {/* Top — near Om */}
        {secondaryButtonText ? (
          <View style={[styles.slot, slotBox, styles.slotTop]} pointerEvents="box-none">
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

        {/* Middle — Start Chanting */}
        <View style={[styles.slot, slotBox, styles.slotMid]} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.85}
            onPress={onPress}>
            <Text style={styles.cardText} numberOfLines={2}>
              {banner?.buttonText || 'Start Japa'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Bottom — announcement or global total japa count */}
        {hasAnnouncements ? (
          <View style={[styles.slot, slotBox, styles.slotBot]} pointerEvents="box-none">
            {onAnnouncementPress ? (
              <TouchableOpacity
                style={[styles.card, styles.cardBot]}
                activeOpacity={0.85}
                accessibilityRole="button"
                onPress={onAnnouncementPress}>
                <Text style={styles.cardText}>{announcementTextLine}</Text>
              </TouchableOpacity>
            ) : (
              <View style={[styles.card, styles.cardBot]} pointerEvents="none">
                <Text style={styles.cardText}>{announcementTextLine}</Text>
              </View>
            )}
          </View>
        ) : showTotalJapa ? (
          <View style={[styles.slot, slotBox, styles.slotBot]} pointerEvents="none">
            <View style={[styles.card, styles.cardBot, styles.totalCountCard]}>
              <Text style={styles.totalCountLabel} numberOfLines={2}>
                Japa count chanted by devotees around the world
              </Text>
              <Text style={styles.totalCountNumber} numberOfLines={1}>
                {Math.round(totalJapaCount || 0).toLocaleString('en-IN')}
              </Text>
            </View>
          </View>
        ) : null}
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
    aspectRatio: 1.76,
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
  // Row that holds one hero button; its left/width come from slotBox.
  slot: {
    position: 'absolute',
    alignItems: 'center',
  },
  slotTop: {top: '4%'},
  // Start Chanting sits a little higher than before (was 45%).
  slotMid: {top: '40%'},
  slotBot: {bottom: '5%'},
  // Fills its slot, which has the shared hero button width.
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
  // Admin banner: hugs its text too, grows in height to show the full text.
  cardBot: {
    height: undefined,
    minHeight: 36,
    paddingVertical: 5,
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
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  totalCountLabel: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 10.5,
    lineHeight: 13,
    textAlign: 'center',
  },
  totalCountNumber: {
    color: '#B45309',
    fontWeight: '900',
    fontSize: 17,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 2,
  },
});
