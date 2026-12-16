import React, {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';

export const LOTUS_MAX_PETALS = 8;

/** Petals on screen (capped) and how many are open from done/total. */
export const lotusOpenPetals = (total: number, done: number) => {
  if (total <= 0) {
    return {petals: 0, open: 0};
  }
  const petals = Math.min(LOTUS_MAX_PETALS, total);
  if (done <= 0) {
    return {petals, open: 0};
  }
  if (done >= total) {
    return {petals, open: petals};
  }
  return {
    petals,
    open: Math.max(1, Math.round((done / total) * petals)),
  };
};

type Props = {
  total: number;
  done: number;
  /** Pixel size of the lotus box. */
  size?: number;
  /** Selected calendar day uses a gold cell — keep petals visible. */
  onGold?: boolean;
};

/**
 * Light View-only lotus. Closed petals = pending tasks; open petals = done.
 * No images, video, or network — state comes from local To Do tasks.
 */
const DayLotus = ({total, done, size = 44, onGold = false}: Props) => {
  const {petals, open} = useMemo(
    () => lotusOpenPetals(total, done),
    [total, done],
  );
  if (petals <= 0) {
    return null;
  }

  const bloomed = open === petals;
  const petalW = Math.max(5, size * 0.26);
  const petalH = Math.max(8, size * 0.4);
  const closedNudge = size * 0.04;
  const openNudge = size * 0.16;
  const seed = Math.max(6, size * 0.2);

  return (
    <View
      style={{width: size, height: size}}
      pointerEvents="none"
      accessibilityLabel={`${done} of ${total} tasks done`}>
      {Array.from({length: petals}, (_, index) => {
        const isOpen = index < open;
        const rotate = (360 / petals) * index;
        const lift = isOpen ? openNudge : closedNudge;
        return (
          <View
            key={index}
            style={[
              styles.spoke,
              {width: size, height: size, transform: [{rotate: `${rotate}deg`}]},
            ]}>
            <View
              style={{
                position: 'absolute',
                top: size / 2 - petalH - lift,
                left: (size - petalW) / 2,
                width: petalW,
                height: isOpen ? petalH : petalH * 0.72,
                borderTopLeftRadius: petalW,
                borderTopRightRadius: petalW,
                borderBottomLeftRadius: petalW * 0.4,
                borderBottomRightRadius: petalW * 0.4,
                backgroundColor: onGold
                  ? isOpen
                    ? '#FFF8EA'
                    : '#F3E2B8'
                  : isOpen
                    ? bloomed
                      ? '#E39A4A'
                      : '#E8B56A'
                    : '#C9B48A',
                borderWidth: size >= 28 ? 1 : 0,
                borderColor: onGold
                  ? '#FFF8EA'
                  : isOpen
                    ? '#B87316'
                    : '#A89070',
                opacity: isOpen ? 1 : 0.72,
              }}
            />
          </View>
        );
      })}
      <View
        style={{
          position: 'absolute',
          width: seed,
          height: seed,
          borderRadius: seed / 2,
          left: (size - seed) / 2,
          top: (size - seed) / 2,
          backgroundColor: onGold
            ? '#FFF8EA'
            : bloomed
              ? '#F2C14E'
              : '#E8D2A6',
          borderWidth: size >= 28 ? 1 : 0,
          borderColor: onGold ? '#FFF8EA' : '#8C531B',
        }}
      />
    </View>
  );
};

export default DayLotus;

const styles = StyleSheet.create({
  spoke: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
