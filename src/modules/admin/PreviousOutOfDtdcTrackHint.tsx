import React from 'react';
import {StyleSheet, Text, TouchableOpacity} from 'react-native';

import Colors from '../../theme/colors';

const PreviousOutOfDtdcTrackHint = ({
  trackId,
  disabled,
  onUse,
}: {
  trackId: string;
  disabled?: boolean;
  onUse: (trackId: string) => void;
}) => {
  if (!trackId) {
    return null;
  }
  return (
    <TouchableOpacity
      disabled={disabled}
      onPress={() => onUse(trackId)}
      activeOpacity={0.8}
      style={styles.suggestion}>
      <Text style={styles.suggestionText}>{trackId}</Text>
    </TouchableOpacity>
  );
};

export default PreviousOutOfDtdcTrackHint;

const styles = StyleSheet.create({
  suggestion: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.white,
  },
  suggestionText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 14,
  },
});
