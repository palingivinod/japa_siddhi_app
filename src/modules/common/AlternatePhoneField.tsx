import React from 'react';
import {StyleSheet, Text, View} from 'react-native';

import {useLanguage} from '../../i18n/LanguageContext';
import Colors from '../../theme/colors';
import MobileWithCountryField from '../auth/components/MobileWithCountryField';
import {AlternatePhoneValue} from '../../utils/alternatePhone';
import {digitsOnly, MOBILE_DIGITS} from '../../utils/validators';

type Props = {
  value: AlternatePhoneValue;
  onChange: (value: AlternatePhoneValue) => void;
  /** Order forms: required (default). Add Address may pass false. */
  required?: boolean;
};

/**
 * Alternative phone number with country picker (India by default).
 * Order / delivery forms show a delivery note and require a valid number.
 */
const AlternatePhoneField = ({
  value,
  onChange,
  required = true,
}: Props) => {
  const {t} = useLanguage();
  const label = required
    ? t('alternatePhoneLabel')
    : `${t('alternatePhoneLabel')} (${t('optional')})`;

  return (
    <View style={styles.wrap}>
      {required ? (
        <Text style={styles.note}>{t('alternatePhoneDeliveryNote')}</Text>
      ) : null}
      <MobileWithCountryField
        label={label}
        country={value.country}
        mobile={value.mobile}
        onCountryChange={country => {
          const code = country.callingCode.replace(/\D/g, '') || '91';
          onChange({
            country,
            mobile:
              code === '91'
                ? digitsOnly(value.mobile).slice(-MOBILE_DIGITS)
                : value.mobile,
          });
        }}
        onMobileChange={mobile => onChange({...value, mobile})}
      />
    </View>
  );
};

export default AlternatePhoneField;

const styles = StyleSheet.create({
  wrap: {marginBottom: 0},
  note: {
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 6,
  },
});
