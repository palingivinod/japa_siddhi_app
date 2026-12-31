import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import ProfileApi from '../auth/services/profileApi';
import SelectField from './SelectField';

export type PinPlace = {
  cityId: number;
  cityName: string;
  stateId: number;
  stateName: string;
};

/** Lets the user pick their place under a PIN code from a dropdown. */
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
  const [busy, setBusy] = useState(false);
  const currentPin = useRef(code);
  currentPin.current = code;

  useEffect(() => {
    setBusy(false);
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

  const selectedValue =
    places.find(
      name =>
        name.toLowerCase() === String(selected || '').trim().toLowerCase(),
    ) || '';

  const choose = async (name: string) => {
    if (busy || name.toLowerCase() === selectedValue.toLowerCase()) {
      return;
    }
    Keyboard.dismiss();
    setBusy(true);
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
      Alert.alert(t('alertPinNotFound'), t('pinNotFound'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('pinSelectPlace')}</Text>
      <SelectField
        value={selectedValue}
        options={places.map(name => ({label: name, value: name}))}
        onChange={name => void choose(name)}
        placeholder={t('pinSelectPlace')}
        title={t('pinSelectPlace')}
      />
      {busy ? (
        <ActivityIndicator
          size="small"
          color={Colors.leafGreen}
          style={styles.busy}
        />
      ) : null}
    </View>
  );
};

export default PinPlacePicker;

const styles = StyleSheet.create({
  wrap: {marginTop: 8, marginBottom: 4},
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  busy: {alignSelf: 'flex-start', marginBottom: 8},
});
