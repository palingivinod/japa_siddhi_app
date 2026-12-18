import React, { useEffect, useState } from 'react';
import { Keyboard, StyleProp, View, ViewStyle } from 'react-native';

type Props = {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/**
 * Backdrop for bottom-sheet modals with text inputs. It never resizes for the
 * keyboard: resizing a Modal window on Android makes the sheet jump while
 * typing and shake when Back closes the keyboard. Pair it with a fixed-height
 * sheet and add useKeyboardHeight() as scroll padding instead.
 */
const KeyboardSheetBackdrop = ({ style, children }: Props) => (
  <View style={style}>{children}</View>
);

/** Current keyboard height, 0 when hidden. */
export const useKeyboardHeight = (): number => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      setHeight(Math.max(0, Number(e?.endCoordinates?.height) || 0));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
};

export default KeyboardSheetBackdrop;
