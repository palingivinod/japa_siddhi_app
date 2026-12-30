import React, {useState} from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';

export type DeliveryPlatformOption = {
  id: number;
  name: string;
};

type Props = {
  platforms: DeliveryPlatformOption[];
  value: string;
  disabled?: boolean;
  onChange: (platformId: string) => void;
};

const DeliveryPlatformDropdown = ({
  platforms,
  value,
  disabled,
  onChange,
}: Props) => {
  const [open, setOpen] = useState(false);
  const selected = platforms.find(platform => String(platform.id) === value);

  return (
    <View>
      <TouchableOpacity
        style={[styles.field, disabled && styles.disabled]}
        disabled={disabled || !platforms.length}
        onPress={() => setOpen(true)}
        activeOpacity={0.85}>
        <Text
          style={[styles.value, !selected && styles.placeholder]}
          numberOfLines={1}>
          {selected?.name || 'Select platform'}
        </Text>
        <Text style={styles.chevron}>▼</Text>
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={() => setOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Select platform</Text>
            <ScrollView style={styles.sheetScroll}>
              {platforms.map(platform => {
                const active = String(platform.id) === value;
                return (
                  <TouchableOpacity
                    key={platform.id}
                    style={[styles.row, active && styles.rowActive]}
                    onPress={() => {
                      onChange(String(platform.id));
                      setOpen(false);
                    }}>
                    <Text style={[styles.rowText, active && styles.rowTextActive]}>
                      {platform.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

export default DeliveryPlatformDropdown;

const styles = StyleSheet.create({
  field: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#FFFDF8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  value: {
    flex: 1,
    color: Colors.textPrimary,
    fontWeight: '700',
    fontSize: 14,
    marginRight: 8,
  },
  placeholder: {
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  chevron: {
    color: Colors.sacredBrown,
    fontSize: 12,
    fontWeight: '800',
  },
  disabled: {opacity: 0.6},
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(40, 24, 12, 0.45)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  sheet: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    paddingVertical: 12,
    maxHeight: '70%',
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  sheetScroll: {maxHeight: 320},
  row: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowActive: {
    backgroundColor: '#FFF4E0',
  },
  rowText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  rowTextActive: {
    color: Colors.templeGold,
  },
});
