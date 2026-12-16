import React, {useEffect, useRef, useState} from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

const ZOOM_FACTOR = 2.5;

/**
 * Full-screen photo viewer. The whole photo is shown (never cropped). Tap the
 * photo to zoom in, drag to move around, tap again to zoom out.
 */
const FullScreenImage = ({
  uri,
  visible,
  onClose,
  onDownload,
  downloadLabel,
  downloading,
}: {
  uri: string;
  visible: boolean;
  onClose: () => void;
  onDownload?: () => void;
  downloadLabel?: string;
  downloading?: boolean;
}) => {
  const {width, height} = useWindowDimensions();
  const [zoomed, setZoomed] = useState(false);
  const verticalRef = useRef<ScrollView>(null);
  const horizontalRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible) {
      setZoomed(false);
    }
  }, [visible]);

  const centerZoomed = () => {
    horizontalRef.current?.scrollTo({
      x: (width * (ZOOM_FACTOR - 1)) / 2,
      animated: false,
    });
    verticalRef.current?.scrollTo({
      y: (height * (ZOOM_FACTOR - 1)) / 2,
      animated: false,
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {zoomed ? (
          <ScrollView
            ref={verticalRef}
            style={styles.fill}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={centerZoomed}>
            <ScrollView
              ref={horizontalRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              onContentSizeChange={centerZoomed}>
              <TouchableOpacity
                activeOpacity={1}
                onPress={() => setZoomed(false)}>
                <Image
                  source={{uri}}
                  style={{
                    width: width * ZOOM_FACTOR,
                    height: height * ZOOM_FACTOR,
                  }}
                  resizeMode="contain"
                />
              </TouchableOpacity>
            </ScrollView>
          </ScrollView>
        ) : (
          <TouchableOpacity
            activeOpacity={1}
            style={styles.fill}
            onPress={() => setZoomed(true)}>
            <Image
              source={{uri}}
              style={{width, height}}
              resizeMode="contain"
            />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={styles.close}
          activeOpacity={0.8}
          onPress={onClose}
          accessibilityLabel="Close photo">
          <Text style={styles.closeText}>✕</Text>
        </TouchableOpacity>
        {onDownload ? (
          <TouchableOpacity
            style={styles.download}
            activeOpacity={0.8}
            disabled={downloading}
            onPress={onDownload}
            accessibilityLabel={downloadLabel || 'Download'}>
            <Text style={styles.downloadText}>
              {downloading ? 'Saving…' : downloadLabel || 'Download'}
            </Text>
          </TouchableOpacity>
        ) : null}
        <Text style={styles.hint}>
          {zoomed ? 'Tap photo to zoom out' : 'Tap photo to zoom in'}
        </Text>
      </View>
    </Modal>
  );
};

export default FullScreenImage;

const styles = StyleSheet.create({
  backdrop: {flex: 1, backgroundColor: '#000'},
  fill: {flex: 1},
  close: {
    position: 'absolute',
    top: 40,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {color: '#fff', fontSize: 22, fontWeight: '700'},
  download: {
    position: 'absolute',
    top: 40,
    left: 16,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadText: {color: '#fff', fontSize: 14, fontWeight: '700'},
  hint: {
    position: 'absolute',
    bottom: 36,
    alignSelf: 'center',
    color: '#fff',
    fontSize: 13,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    overflow: 'hidden',
  },
});
