import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../../theme/colors';

export type AnnadanamConfirmRow = {label: string; value: string};

type Props = {
  visible: boolean;
  title: string;
  hint?: string;
  rows: AnnadanamConfirmRow[];
  totalLabel: string;
  totalAmount: number;
  editLabel: string;
  confirmLabel: string;
  onEdit: () => void;
  onConfirm: () => void;
};

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** "2026-12-25" -> "25 Dec 2026"; anything else is returned as-is. */
export const formatConfirmDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) {
    return String(iso || '').trim();
  }
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
};

const AnnadanamConfirmModal = ({
  visible,
  title,
  hint,
  rows,
  totalLabel,
  totalAmount,
  editLabel,
  confirmLabel,
  onEdit,
  onConfirm,
}: Props) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onEdit}>
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}>
          {rows
            .filter(row => String(row.value || '').trim().length > 0)
            .map(row => (
              <View key={row.label} style={styles.row}>
                <Text style={styles.rowLabel}>{row.label}</Text>
                <Text style={styles.rowValue}>{row.value}</Text>
              </View>
            ))}
        </ScrollView>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{totalLabel}</Text>
          <Text style={styles.totalValue}>
            ₹{totalAmount.toLocaleString('en-IN')}
          </Text>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.btn, styles.btnEdit]}
            activeOpacity={0.8}
            onPress={onEdit}>
            <Text style={styles.btnEditText}>{editLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, styles.btnPay]}
            activeOpacity={0.8}
            onPress={onConfirm}>
            <Text style={styles.btnPayText}>{confirmLabel}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  </Modal>
);

export default AnnadanamConfirmModal;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: 18,
    maxHeight: '85%',
    borderWidth: 1.5,
    borderColor: '#E8D2A6',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  hint: {
    marginTop: 6,
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  list: {
    marginTop: 14,
  },
  listContent: {
    paddingBottom: 4,
  },
  row: {
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E6D0',
  },
  rowLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  rowValue: {
    marginTop: 3,
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.textPrimary,
    lineHeight: 21,
  },
  totalRow: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#FFF7E6',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  totalValue: {
    fontSize: 19,
    fontWeight: '900',
    color: Colors.leafGreen,
  },
  actions: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 10,
  },
  btn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnEdit: {
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
  },
  btnEditText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
  btnPay: {
    backgroundColor: Colors.templeGold,
  },
  btnPayText: {
    color: Colors.sacredBrown,
    fontWeight: '900',
    fontSize: 14,
  },
});
