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
import {pickAndCropPhotos, pickCroppedPhoto} from '../../services/cropPhoto';
import {pickAudioFiles, pickGalleryVideos} from '../../services/mediaPick';
import {
  createAdminGalleryPost,
  deleteAdminGalleryPost,
  GalleryKind,
  GalleryPost,
  loadAdminGallery,
  updateAdminGalleryPost,
} from '../../services/galleryApi';
import AdminScreenLayout from './AdminScreenLayout';

type PickedFile = {
  uri: string;
  type: string;
  fileName: string;
  kind: GalleryKind;
};

const MAX_BATCH = 20;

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
  const [postLink, setPostLink] = useState('');
  const [postLinkName, setPostLinkName] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [editing, setEditing] = useState<GalleryPost | null>(null);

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

  const resetForm = () => {
    setPostTitle('');
    setPostDesc('');
    setPostLink('');
    setPostLinkName('');
    setFiles([]);
    setEditing(null);
    setKind('image');
  };

  const addFiles = (next: PickedFile[]) => {
    if (!next.length) {
      return;
    }
    setFiles(current => {
      const room = Math.max(0, MAX_BATCH - current.length);
      if (room === 0) {
        Alert.alert('Gallery', `You can post up to ${MAX_BATCH} files at a time.`);
        return current;
      }
      return [...current, ...next.slice(0, room)];
    });
  };

  const pickPhotos = async (replace = false) => {
    try {
      const picked = await pickAndCropPhotos(replace ? 1 : 10);
      const mapped = picked.map(file => ({...file, kind: 'image' as const}));
      if (replace) {
        setFiles(mapped);
        return;
      }
      addFiles(mapped);
    } catch (err: any) {
      Alert.alert('Media', err?.message || 'Could not pick photos.');
    }
  };

  const pickOnePhoto = async (replace = false) => {
    try {
      const picked = await pickCroppedPhoto({
        title: 'Gallery photo',
        camera: 'Camera',
        gallery: 'Gallery',
        cancel: 'Cancel',
      });
      if (!picked) {
        return;
      }
      const mapped = [{...picked, kind: 'image' as const}];
      if (replace) {
        setFiles(mapped);
        return;
      }
      addFiles(mapped);
    } catch (err: any) {
      Alert.alert('Media', err?.message || 'Could not pick this photo.');
    }
  };

  const pickVideos = async (replace = false) => {
    try {
      const picked = await pickGalleryVideos(replace ? 1 : 10);
      const mapped = picked.map(file => ({...file, kind: 'video' as const}));
      if (replace) {
        setFiles(mapped);
        return;
      }
      addFiles(mapped);
    } catch (err: any) {
      Alert.alert('Media', err?.message || 'Could not pick videos.');
    }
  };

  const pickAudios = async (replace = false) => {
    try {
      const picked = await pickAudioFiles(replace ? 1 : 10);
      const mapped = picked.map(file => ({...file, kind: 'audio' as const}));
      if (replace) {
        setFiles(mapped);
        return;
      }
      addFiles(mapped);
    } catch (err: any) {
      if (String(err?.message || '') === 'not_audio') {
        Alert.alert('Audio only', 'Please select an audio file.');
        return;
      }
      Alert.alert('Media', err?.message || 'Could not pick audio files.');
    }
  };

  const publish = async () => {
    if (!editing && files.length === 0) {
      Alert.alert('Post', 'Add photos, videos, or audio files first.');
      return;
    }
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      let catalog;
      if (editing) {
        catalog = await updateAdminGalleryPost({
          id: editing.id,
          kind: files[0]?.kind || kind,
          title: postTitle.trim(),
          description: postDesc.trim(),
          linkUrl: postLink.trim(),
          linkLabel: postLink.trim() ? postLinkName.trim() : '',
          media: files[0] || null,
        });
      } else {
        for (const file of files) {
          catalog = await createAdminGalleryPost({
            categoryId,
            kind: file.kind,
            title: postTitle.trim(),
            description: postDesc.trim(),
            linkUrl: postLink.trim(),
            linkLabel: postLink.trim() ? postLinkName.trim() : '',
            media: file,
          });
        }
      }
      setPosts(
        (catalog?.posts || []).filter(item => item.categoryId === categoryId),
      );
      resetForm();
    } catch (err: any) {
      Alert.alert(
        'Post',
        getApiError(
          err,
          editing ? 'Could not update this post.' : 'Could not add this post.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (post: GalleryPost) => {
    setEditing(post);
    setKind(post.kind);
    setPostTitle(post.title || '');
    setPostDesc(post.description || '');
    setPostLink(post.linkUrl || '');
    setPostLinkName(post.linkLabel || '');
    setFiles([]);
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
            if (editing?.id === post.id) {
              resetForm();
            }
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
    <AdminScreenLayout title={title} tab="AdminDashboard">
      <Text style={styles.heading}>{title}</Text>
      <Text style={styles.sub}>
        {editing
          ? 'Edit this post. Title, description, link, and link name are optional. Pick a new file only if you want to replace the current one.'
          : 'Add photos, videos, and audio in one batch. Example: 1 photo, 1 video, and 2 audio files, then Post to gallery. Each file becomes its own post. Title, description, link, and link name are optional and apply to every file in this batch.'}
      </Text>

      {editing ? (
        <>
          <View style={styles.kindRow}>
            {(['image', 'video', 'audio'] as GalleryKind[]).map(item => (
              <TouchableOpacity
                key={item}
                style={[styles.kindBtn, kind === item && styles.kindBtnOn]}
                onPress={() => {
                  setKind(item);
                  setFiles([]);
                }}>
                <Text
                  style={[styles.kindText, kind === item && styles.kindTextOn]}>
                  {item === 'image'
                    ? 'Image'
                    : item === 'video'
                      ? 'Video'
                      : 'Audio'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            style={styles.pickBtn}
            onPress={() => {
              if (kind === 'image') {
                void pickOnePhoto(true);
                return;
              }
              if (kind === 'video') {
                void pickVideos(true);
                return;
              }
              void pickAudios(true);
            }}>
            <Text style={styles.pickText}>
              {files.length ? 'Change file' : 'Replace file (optional)'}
            </Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <TouchableOpacity
            style={styles.pickBtn}
            onPress={() => void pickPhotos()}>
            <Text style={styles.pickText}>Add photos (crop each)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.pickBtn, styles.pickBtnAlt]}
            onPress={() => void pickOnePhoto()}>
            <Text style={styles.pickText}>Add camera or one photo</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.pickBtn, styles.pickBtnAlt]}
            onPress={() => void pickVideos()}>
            <Text style={styles.pickText}>Add videos</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.pickBtn, styles.pickBtnAlt]}
            onPress={() => void pickAudios()}>
            <Text style={styles.pickText}>Add audio files</Text>
          </TouchableOpacity>
        </>
      )}

      {files.length > 0 ? (
        <View style={styles.batch}>
          <Text style={styles.batchTitle}>
            {files.length} file{files.length === 1 ? '' : 's'} ready to post
          </Text>
          {files.map((file, index) => (
            <View key={`${file.uri}-${index}`} style={styles.batchRow}>
              {file.kind === 'image' ? (
                <Image source={{uri: file.uri}} style={styles.previewThumb} />
              ) : (
                <View style={[styles.previewThumb, styles.mediaThumb]}>
                  <Text style={styles.mediaIcon}>
                    {file.kind === 'video' ? '▶' : '♪'}
                  </Text>
                </View>
              )}
              <View style={styles.copy}>
                <Text style={styles.cardTitle}>
                  {file.kind === 'image'
                    ? 'Photo'
                    : file.kind === 'video'
                      ? 'Video'
                      : 'Audio'}
                </Text>
                <Text style={styles.fileName} numberOfLines={1}>
                  {file.fileName}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  setFiles(current => current.filter((_, i) => i !== index))
                }>
                <Text style={styles.delete}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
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
      <Text style={styles.label}>Link (optional)</Text>
      <TextInput
        style={styles.input}
        value={postLink}
        onChangeText={setPostLink}
        placeholder="https://"
        placeholderTextColor={Colors.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <Text style={styles.label}>Link name (optional)</Text>
      <TextInput
        style={styles.input}
        value={postLinkName}
        onChangeText={setPostLinkName}
        placeholder="Name shown to users"
        placeholderTextColor={Colors.placeholder}
      />

      <TouchableOpacity
        style={styles.saveBtn}
        onPress={() => void publish()}
        disabled={saving}>
        {saving ? (
          <ActivityIndicator color={Colors.white} />
        ) : (
          <Text style={styles.saveText}>
            {editing ? 'Save changes' : 'Post to gallery'}
          </Text>
        )}
      </TouchableOpacity>
      {editing || files.length ? (
        <TouchableOpacity style={styles.cancelBtn} onPress={resetForm}>
          <Text style={styles.cancelText}>
            {editing ? 'Cancel edit' : 'Clear selected files'}
          </Text>
        </TouchableOpacity>
      ) : null}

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
              {post.linkUrl ? (
                <Text style={styles.cardDesc} numberOfLines={1}>
                  {post.linkLabel || post.linkUrl}
                </Text>
              ) : null}
            </View>
            <View style={styles.actions}>
              <TouchableOpacity onPress={() => startEdit(post)}>
                <Text style={styles.edit}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removePost(post)}>
                <Text style={styles.delete}>Delete</Text>
              </TouchableOpacity>
            </View>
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
  pickBtnAlt: {marginTop: 8},
  pickText: {fontWeight: '800', color: Colors.sacredBrown},
  batch: {marginTop: 12},
  batchTitle: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    marginBottom: 8,
  },
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 8,
    marginBottom: 8,
  },
  previewThumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    backgroundColor: Colors.iconBackground,
  },
  fileName: {
    marginTop: 2,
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
  cancelBtn: {
    marginTop: 8,
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {color: Colors.leafGreen, fontWeight: '800'},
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
  actions: {alignItems: 'flex-end', gap: 8},
  edit: {color: Colors.templeGold, fontWeight: '800'},
  delete: {color: Colors.error, fontWeight: '800'},
});
