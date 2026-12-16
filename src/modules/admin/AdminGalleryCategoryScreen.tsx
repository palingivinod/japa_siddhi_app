import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {getApiError} from '../../services/apiService';
import {pickCroppedPhoto} from '../../services/cropPhoto';
import {pickAudioFile, pickFeedbackVideo} from '../../services/mediaPick';
import {
  createAdminGalleryPost,
  deleteAdminGalleryPost,
  GalleryKind,
  GalleryPost,
  loadAdminGallery,
} from '../../services/galleryApi';
import AdminScreenLayout from './AdminScreenLayout';

const AdminGalleryCategoryScreen = () => {
  const route = useRoute<any>();
  const categoryId = String(route.params?.categoryId || '');
  const title = String(route.params?.title || 'Gallery');

  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<GalleryKind>('image');
  const [postTitle, setPostTitle] = useState('');
  const [postDesc, setPostDesc] = useState('');
  const [media, setMedia] = useState<{
    uri: string;
    type: string;
    fileName: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const catalog = await loadAdminGallery();
      setPosts(
        (catalog.posts || []).filter(item => item.categoryId === categoryId),
      );
    } catch (err: any) {
      Alert.alert('Gallery', getApiError(err, 'Could not load posts.'));
    } finally {
      setLoading(false);
    }
  }, [categoryId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const pickMedia = async () => {
    try {
      if (kind === 'image') {
        const picked = await pickCroppedPhoto({
          title: 'Gallery photo',
          camera: 'Camera',
          gallery: 'Gallery',
          cancel: 'Cancel',
        });
        if (picked) {
          setMedia(picked);
        }
        return;
      }
      if (kind === 'video') {
        const picked = await pickFeedbackVideo();
        if (picked) {
          setMedia(picked);
        }
        return;
      }
      const picked = await pickAudioFile();
      if (picked) {
        setMedia(picked);
      }
    } catch (err: any) {
      if (String(err?.message || '') === 'not_audio') {
        Alert.alert('Audio only', 'Please select an audio file.');
        return;
      }
      Alert.alert('Media', err?.message || 'Could not pick this file.');
    }
  };

  const publish = async () => {
    if (!media?.uri) {
      Alert.alert('Post', 'Choose an image, video, or audio file.');
      return;
    }
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      const catalog = await createAdminGalleryPost({
        categoryId,
        kind,
        title: postTitle.trim(),
        description: postDesc.trim(),
        media,
      });
      setPosts(
        (catalog.posts || []).filter(item => item.categoryId === categoryId),
      );
      setPostTitle('');
      setPostDesc('');
      setMedia(null);
    } catch (err: any) {
      Alert.alert('Post', getApiError(err, 'Could not add this post.'));
    } finally {
      setSaving(false);
    }
  };

  const removePost = (post: GalleryPost) => {
    Alert.alert('Delete post', 'Remove this gallery post?', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const catalog = await deleteAdminGalleryPost(post.id);
            setPosts(
              (catalog.posts || []).filter(
                item => item.categoryId === categoryId,
              ),
            );
          } catch (err: any) {
            Alert.alert(
              'Delete failed',
              getApiError(err, 'Could not delete this post.'),
            );
          }
        },
      },
    ]);
  };

  return (
    <AdminScreenLayout title={title} tab="AdminGallery">
      <Text style={styles.heading}>{title}</Text>
      <Text style={styles.sub}>
        Add an image, video, or audio post. Title and description are optional.
        If you skip them, users see only the uploaded file.
      </Text>

      <View style={styles.kindRow}>
        {(['image', 'video', 'audio'] as GalleryKind[]).map(item => (
          <TouchableOpacity
            key={item}
            style={[styles.kindBtn, kind === item && styles.kindBtnOn]}
            onPress={() => {
              setKind(item);
              setMedia(null);
            }}>
            <Text style={[styles.kindText, kind === item && styles.kindTextOn]}>
              {item === 'image' ? 'Image' : item === 'video' ? 'Video' : 'Audio'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={styles.pickBtn} onPress={() => void pickMedia()}>
        <Text style={styles.pickText}>
          {media
            ? 'Change file'
            : kind === 'image'
              ? 'Pick and crop image'
              : kind === 'video'
                ? 'Pick video'
                : 'Pick audio'}
        </Text>
      </TouchableOpacity>
      {media && kind === 'image' ? (
        <Image source={{uri: media.uri}} style={styles.preview} />
      ) : null}
      {media && kind !== 'image' ? (
        <Text style={styles.fileName}>{media.fileName}</Text>
      ) : null}

      <Text style={styles.label}>Title (optional)</Text>
      <TextInput
        style={styles.input}
        value={postTitle}
        onChangeText={setPostTitle}
        placeholder="Post title"
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>Description (optional)</Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={postDesc}
        onChangeText={setPostDesc}
        placeholder="Post description"
        placeholderTextColor={Colors.placeholder}
        multiline
      />

      <TouchableOpacity
        style={styles.saveBtn}
        onPress={() => void publish()}
        disabled={saving}>
        {saving ? (
          <ActivityIndicator color={Colors.white} />
        ) : (
          <Text style={styles.saveText}>Post to gallery</Text>
        )}
      </TouchableOpacity>

      <Text style={styles.section}>Posts</Text>
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} />
      ) : posts.length === 0 ? (
        <Text style={styles.empty}>No posts in this category yet.</Text>
      ) : (
        posts.map(post => (
          <View key={post.id} style={styles.card}>
            {post.kind === 'image' ? (
              <Image source={{uri: post.mediaUrl}} style={styles.thumb} />
            ) : (
              <View style={[styles.thumb, styles.mediaThumb]}>
                <Text style={styles.mediaIcon}>
                  {post.kind === 'video' ? '▶' : '♪'}
                </Text>
              </View>
            )}
            <View style={styles.copy}>
              <Text style={styles.cardTitle}>
                {post.title || post.kind.toUpperCase()}
              </Text>
              {post.description ? (
                <Text style={styles.cardDesc} numberOfLines={2}>
                  {post.description}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity onPress={() => removePost(post)}>
              <Text style={styles.delete}>Delete</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </AdminScreenLayout>
  );
};

export default AdminGalleryCategoryScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 22, fontWeight: '800', color: Colors.sacredBrown},
  sub: {
    marginTop: 6,
    marginBottom: 12,
    color: Colors.leafGreen,
    fontWeight: '600',
  },
  kindRow: {flexDirection: 'row', gap: 8, marginBottom: 10},
  kindBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: Colors.white,
  },
  kindBtnOn: {
    backgroundColor: Colors.templeGold,
    borderColor: Colors.templeGold,
  },
  kindText: {fontWeight: '800', color: Colors.sacredBrown},
  kindTextOn: {color: Colors.white},
  pickBtn: {
    backgroundColor: Colors.iconBackground,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pickText: {fontWeight: '800', color: Colors.sacredBrown},
  preview: {
    marginTop: 10,
    width: '100%',
    height: 180,
    borderRadius: 12,
    backgroundColor: Colors.iconBackground,
  },
  fileName: {
    marginTop: 8,
    color: Colors.leafGreen,
    fontWeight: '700',
  },
  label: {
    marginTop: 10,
    marginBottom: 4,
    color: Colors.sacredBrown,
    fontWeight: '700',
  },
  input: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.sacredBrown,
  },
  area: {minHeight: 80, textAlignVertical: 'top'},
  saveBtn: {
    marginTop: 14,
    backgroundColor: Colors.templeGold,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveText: {color: Colors.white, fontWeight: '800', fontSize: 16},
  section: {
    marginTop: 22,
    marginBottom: 10,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  empty: {color: Colors.leafGreen, fontWeight: '600'},
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 10,
    marginBottom: 10,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    backgroundColor: Colors.iconBackground,
  },
  mediaThumb: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2A2118',
  },
  mediaIcon: {color: Colors.white, fontSize: 20, fontWeight: '800'},
  copy: {flex: 1, marginHorizontal: 10},
  cardTitle: {color: Colors.sacredBrown, fontWeight: '800'},
  cardDesc: {marginTop: 2, color: Colors.leafGreen, fontWeight: '600'},
  delete: {color: Colors.error, fontWeight: '800'},
});
