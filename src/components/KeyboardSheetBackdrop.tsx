import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleProp,
  ViewStyle,
} from 'react-native';

type Props = {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/**
 * Backdrop for bottom-sheet modals with text inputs. Modal windows are drawn
 * edge-to-edge on Android, so the window does not resize for the keyboard;
 * the sheet has to be lifted here instead.
 */
const KeyboardSheetBackdrop = ({ style, children }: Props) => (
  <KeyboardAvoidingView
    style={style}
    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
  >
    {children}
  </KeyboardAvoidingView>
);

export default KeyboardSheetBackdrop;
