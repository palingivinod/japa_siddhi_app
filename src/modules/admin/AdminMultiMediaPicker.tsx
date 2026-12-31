import React, {useState} from 'react';
import {
  Alert,
  Image,
  Keyboard,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import {TemplateMedia} from '../../services/activities';
import {pickAndCropPhotos, takeCroppedPhoto} from '../../services/cropPhoto';
import {pickAudioFiles, pickGalleryVideos, recordVideo} from '../../services/mediaPick';
import {resolveMediaUrl} from '../../services/profilePhoto';

type Kind = TemplateMedia['type'];
type PickedFile = {uri: string; type?: string | null; fileName?: string | null};

const MAX_MEDIA = 100;
const PICK_BATCH = 10;

const LABEL: Record<Kind, string> = {image: 'Photo', video: 'Video', audio: 'Audio'};
const ADD_LABEL: Record<Kind, string> = {
  image: 'ADD PHOTOS',
  video: 'ADD VIDEOS',
  audio: 'ADD AUDIO',
};
const FALLBACK: Record<Kind, {type: string; name: string}> = {
  image: {type: 'image/jpeg', name: 'notification.jpg'},
  video: {type: 'video/mp4', name: 'notification.mp4'},
  audio: {type: 'audio/mpeg', name: 'notification.mp3'},
};

/** First file of a kind, for the single-file fields older apps read. */
export const firstMediaUrl = (media: TemplateMedia[], kind: Kind) =>
  media.find(item => item.type === kind)?.url || undefined;

const chooseSource = (title: string, camera: string) =>
  new Promise<'camera' | 'gallery' | null>(resolve => {
    Keyboard.dismiss();
    setTimeout(() => {
      Alert.alert(
        title,
        undefined,
        [
          {text: camera, onPress: () => resolve('camera')},
          {text: 'Gallery', onPress: () => resolve('gallery')},
          {text: 'Cancel', style: 'cancel', onPress: () => resolve(null)},
        ],
        {cancelable: true, onDismiss: () => resolve(null)},
      );
    }, 80);
  });

const pickFiles = async (kind: Kind, limit: number): Promise<PickedFile[]> => {
  if (kind === 'audio') {
    return pickAudioFiles(limit);
  }
  const source =
    kind === 'image'
      ? await chooseSource('Add photos', 'Camera')
      : await chooseSource('Add videos', 'Record video');
  if (!source) {
    return [];
  }
  if (source === 'camera') {
    const one = kind === 'image' ? await takeCroppedPhoto() : await recordVideo();
    return one?.uri ? [one] : [];
  }
  return kind === 'image' ? pickAndCropPhotos(limit) : pickGalleryVideos(limit);
};

const uploadFile = async (kind: Kind, file: PickedFile) => {
  const formData = new FormData();
  formData.append(kind, {
    uri: file.uri,
    type: file.type || FALLBACK[kind].type,
    name: file.fileName || FALLBACK[kind].name,
  } as any);
  const response = await apiService.post(`/admin/notifications/upload-${kind}`, formData);
  const data = response.data?.data || {};
  const url = data[`${kind}Url`] || data.path || '';
  if (!url) {
    throw new Error(`No ${kind} URL returned`);
  }
  return String(url);
};

/** Attaches any number of photos, videos and audio files to one message. */
const AdminMultiMediaPicker = ({
  media,
  onChange,
  onUploadingChange,
  disabled,
}: {
  media: TemplateMedia[];
  onChange: React.Dispatch<React.SetStateAction<TemplateMedia[]>>;
  onUploadingChange: (uploading: boolean) => void;
  disabled?: boolean;
}) => {
  const [uploading, setUploading] = useState<'' | Kind>('');
  const locked = Boolean(disabled || uploading);

  const add = async (kind: Kind) => {
    const room = Math.min(PICK_BATCH, MAX_MEDIA - media.length);
    if (room <= 0) {
      Alert.alert('Limit reached', `You can attach up to ${MAX_MEDIA} files.`);
      return;
    }
    try {
      const picked = await pickFiles(kind, room);
      if (!picked.length) {
        return;
      }
      setUploading(kind);
      onUploadingChange(true);
      for (const file of picked.slice(0, room)) {
        const url = await uploadFile(kind, file);
        onChange(prev => [...prev, {type: kind, url}]);
      }
    } catch (err: any) {
      const code = String(err?.message || '');
      if (code === 'native_module_missing') {
        Alert.alert(
          'Picker unavailable',
          'Rebuild the app so the media picker native module is linked.',
        );
      } else if (code === 'permission') {
        Alert.alert(
          'Permission needed',
          'Please allow camera or gallery access to attach this file.',
        );
      } else if (code === 'not_audio') {
        Alert.alert('Audio file required', 'Please select an audio file (MP3, M4A, WAV).');
      } else {
        Alert.alert(
          'Upload failed',
          getApiError(err, `Could not upload ${LABEL[kind].toLowerCase()}.`),
        );
      }
    } finally {
      setUploading('');
      onUploadingChange(false);
    }
  };

  return (
    <View>
      {media.map((item, index) => {
        const ordinal = media
          .slice(0, index + 1)
          .filter(entry => entry.type === item.type).length;
        return (
          <View key={`${index}-${item.url}`} style={styles.item}>
            {item.type === 'image' ? (
              <Image
                source={{uri: resolveMediaUrl(item.url) || undefined}}
                style={styles.thumb}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.thumb, styles.iconBox]}>
                <Text style={styles.icon}>{item.type === 'video' ? '▶' : '🔊'}</Text>
              </View>
            )}
            <Text style={styles.itemTitle}>
              {LABEL[item.type]} {ordinal}
            </Text>
            <TouchableOpacity
              style={styles.remove}
              disabled={locked}
              onPress={() => onChange(prev => prev.filter((_, i) => i !== index))}>
              <Text style={styles.removeText}>REMOVE</Text>
            </TouchableOpacity>
          </View>
        );
      })}
      <View style={styles.row}>
        {(['image', 'video', 'audio'] as Kind[]).map(kind => (
          <TouchableOpacity
            key={kind}
            style={[styles.add, locked && styles.dim]}
            disabled={locked}
            activeOpacity={0.85}
            onPress={() => void add(kind)}>
            <Text style={styles.addText}>
              {uploading === kind ? 'UPLOADING...' : ADD_LABEL[kind]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.hint}>
        You can add several files of each type. All of them are sent in this one message.
      </Text>
    </View>
  );
};

export default AdminMultiMediaPicker;

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 8,
    marginTop: 8,
  },
  thumb: {width: 48, height: 48, borderRadius: 8, backgroundColor: Colors.cream},
  iconBox: {alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4EFE6'},
  icon: {fontSize: 18, color: Colors.leafGreen},
  itemTitle: {
    flex: 1,
    marginHorizontal: 10,
    fontSize: 13,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  remove: {
    borderWidth: 1,
    borderColor: '#D32F2F',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  removeText: {fontSize: 10.5, fontWeight: '800', color: '#D32F2F'},
  row: {flexDirection: 'row', gap: 8, marginTop: 10},
  add: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  dim: {opacity: 0.6},
  addText: {fontSize: 11.5, fontWeight: '800', color: Colors.sacredBrown, textAlign: 'center'},
  hint: {marginTop: 6, fontSize: 12, color: Colors.textSecondary, lineHeight: 17},
});
