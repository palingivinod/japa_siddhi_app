import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import ProfileApi from '../auth/services/profileApi';

const COLLAPSED = 8;

export type PinPlace = {
  cityId: number;
  cityName: string;
  stateId: number;
  stateName: string;
};

/** Lists every place under a PIN code so the user can pick theirs. */
const PinPlacePicker = ({
  pin,
  selected,
  onSelect,
}: {
  pin: string;
  selected: string;
  onSelect: (place: PinPlace) => void;
}) => {
  const {t} = useLanguage();
  const code = String(pin || '').replace(/\D/g, '');
  const [loaded, setLoaded] = useState<{pin: string; places: string[]}>({
    pin: '',
    places: [],
  });
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState('');
  const currentPin = useRef(code);
  currentPin.current = code;

  useEffect(() => {
    setExpanded(false);
    setBusy('');
    if (code.length !== 6) {
      return;
    }
    let active = true;
    ProfileApi.lookupPin(code)
      .then(found => {
        if (active) {
          setLoaded({
            pin: code,
            places: Array.isArray(found?.places) ? found.places.map(String) : [],
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [code]);

  const places = loaded.pin === code ? loaded.places : [];
  if (places.length < 2) {
    return null;
  }

  const isOn = (name: string) =>
    name.toLowerCase() === String(selected || '').trim().toLowerCase();
  const shown = expanded
    ? places
    : places.filter((name, index) => index < COLLAPSED || isOn(name));

  const choose = async (name: string) => {
    if (busy || isOn(name)) {
      return;
    }
    Keyboard.dismiss();
    setBusy(name);
    try {
      const found = await ProfileApi.lookupPin(code, name);
      if (currentPin.current !== code) {
        return;
      }
      onSelect({
        cityId: Number(found.cityId),
        cityName: String(found.cityName || name),
        stateId: Number(found.stateId),
        stateName: String(found.stateName || ''),
      });
    } catch {
      Alert.alert(t('pinCode'), t('pinNotFound'));
    } finally {
      setBusy('');
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('pinSelectPlace')}</Text>
      <View style={styles.list}>
        {shown.map(name => {
          const on = isOn(name);
          return (
            <TouchableOpacity
              key={name}
              style={[styles.chip, on && styles.chipOn]}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{checked: on}}
              onPress={() => void choose(name)}>
              {busy === name ? (
                <ActivityIndicator size="small" color={Colors.leafGreen} />
              ) : (
                <Text style={[styles.chipText, on && styles.chipTextOn]}>
                  {on ? `✓ ${name}` : name}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      {!expanded && shown.length < places.length ? (
        <TouchableOpacity onPress={() => setExpanded(true)}>
          <Text style={styles.more}>{t('pinShowAllPlaces')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

export default PinPlacePicker;

const styles = StyleSheet.create({
  wrap: {marginTop: 8, marginBottom: 12},
  title: {fontSize: 13, fontWeight: '700', color: Colors.sacredBrown, marginBottom: 8},
  list: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  chip: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipOn: {borderColor: Colors.leafGreen, backgroundColor: '#E4EFDF'},
  chipText: {fontSize: 13, color: Colors.textPrimary},
  chipTextOn: {fontWeight: '800', color: Colors.leafGreen},
  more: {marginTop: 8, fontSize: 13, fontWeight: '800', color: Colors.leafGreen},
});
