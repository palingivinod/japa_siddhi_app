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
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {getApiError} from '../../services/apiService';
import {pickAndCropPhotos, pickCroppedPhoto} from '../../services/cropPhoto';
import {
  pickAudioFiles,
  pickGalleryDocuments,
  pickGalleryVideos,
} from '../../services/mediaPick';
import {
  categoryCover,
  categoryLabel,
  childCategories,
  createAdminGalleryCategory,
  createAdminGalleryPost,
  deleteAdminGalleryCategory,
  deleteAdminGalleryPost,
  GalleryCategory,
  galleryCoverFile,
  galleryPostFiles,
  galleryPostLinks,
  GalleryKind,
  GalleryPost,
  isTopLevelCategory,
  loadAdminGallery,
  updateAdminGalleryPost,
} from '../../services/galleryApi';
import type {PickedPhoto} from '../../services/profilePhoto';
import AdminScreenLayout from './AdminScreenLayout';

type PickedFile = {
  uri: string;
  type: string;
  fileName: string;
  kind: GalleryKind;
};

const MAX_BATCH = 20;

const emptyLink = () => ({url: '', name: ''});

const formatPostDate = (value?: string) => {
  const date = new Date(String(value || ''));
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const AdminGalleryCategoryScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const categoryId = String(route.params?.categoryId || '');
  const title = String(route.params?.title || 'Gallery');

  const [category, setCategory] = useState<GalleryCategory | null>(null);
  const [subcategories, setSubcategories] = useState<GalleryCategory[]>([]);
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingSub, setSavingSub] = useState(false);
  const [subTitle, setSubTitle] = useState('');
  const [subDescription, setSubDescription] = useState('');
  const [subIcon, setSubIcon] = useState<PickedPhoto | null>(null);
  const [subImage, setSubImage] = useState<PickedPhoto | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postDesc, setPostDesc] = useState('');
  const [links, setLinks] = useState([emptyLink()]);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [removedUrls, setRemovedUrls] = useState<string[]>([]);
  const [editing, setEditing] = useState<GalleryPost | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const catalog = await loadAdminGallery();
      const nextCategory =
        (catalog.categories || []).find(item => item.id === categoryId) || null;
      setCategory(nextCategory);
      setSubcategories(
        nextCategory && isTopLevelCategory(nextCategory)
          ? childCategories(catalog.categories || [], categoryId)
          : [],
      );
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

  const canAddSubcategory = Boolean(
    category && isTopLevelCategory(category),
  );

  const pickSubPhoto = async (which: 'icon' | 'image') => {
    try {
      const picked = await pickCroppedPhoto({
        title: which === 'icon' ? 'Subcategory icon' : 'Subcategory image',
        camera: 'Camera',
        gallery: 'Gallery',
        cancel: 'Cancel',
      });
      if (!picked) {
        return;
      }
      if (which === 'icon') {
        setSubIcon(picked);
      } else {
        setSubImage(picked);
      }
    } catch (err: any) {
      Alert.alert('Photo', err?.message || 'Could not pick a photo.');
    }
  };

  const saveSubcategory = async () => {
    if (savingSub || !canAddSubcategory) {
      return;
    }
    if (
      !subTitle.trim() &&
      !subDescription.trim() &&
      !subIcon &&
      !subImage
    ) {
      Alert.alert(
        'Subcategory',
        'Add a title, description, icon, or image. All of these are optional, but at least one is needed.',
      );
      return;
    }
    setSavingSub(true);
    try {
      const catalog = await createAdminGalleryCategory({
        title: subTitle.trim(),
        description: subDescription.trim(),
        parentId: categoryId,
        icon: subIcon,
        image: subImage,
      });
      setSubcategories(
        childCategories(catalog.categories || [], categoryId),
      );
      setSubTitle('');
      setSubDescription('');
      setSubIcon(null);
      setSubImage(null);
    } catch (err: any) {
      Alert.alert(
        'Subcategory',
        getApiError(err, 'Could not add subcategory.'),
      );
    } finally {
      setSavingSub(false);
    }
  };

  const removeSubcategory = (item: GalleryCategory) => {
    Alert.alert(
      'Delete subcategory',
      'This removes the subcategory and every post inside it.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const catalog = await deleteAdminGalleryCategory(item.id);
              setSubcategories(
                childCategories(catalog.categories || [], categoryId),
              );
            } catch (err: any) {
              Alert.alert(
                'Delete failed',
                getApiError(err, 'Could not delete this subcategory.'),
              );
            }
          },
        },
      ],
    );
  };

  const resetForm = () => {
    setPostTitle('');
    setPostDesc('');
    setLinks([emptyLink()]);
    setFiles([]);
    setRemovedUrls([]);
    setEditing(null);
    setFormOpen(false);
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

  const pickDocuments = async () => {
    try {
      const picked = await pickGalleryDocuments(10);
      addFiles(picked.map(file => ({...file, kind: 'document' as const})));
    } catch (err: any) {
      Alert.alert('Document', err?.message || 'Could not pick documents.');
    }
  };

  const publish = async () => {
    const title = postTitle.trim();
    const description = postDesc.trim();
    const readyLinks = links
      .map(item => ({
        url: item.url.trim(),
        label: item.url.trim() ? item.name.trim() : '',
      }))
      .filter(item => item.url);
    if (
      !editing &&
      files.length === 0 &&
      !title &&
      !description &&
      readyLinks.length === 0
    ) {
      Alert.alert(
        'Post',
        'Add a title, description, link, photo, video, audio, or document. None of these are required on their own.',
      );
      return;
    }
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      const payloadFiles = files.map(file => ({
        uri: file.uri,
        type: file.type,
        fileName: file.fileName,
        kind:
          file.kind === 'document' ||
          file.kind === 'video' ||
          file.kind === 'audio'
            ? file.kind
            : 'image',
      }));
      let catalog;
      if (editing) {
        catalog = await updateAdminGalleryPost({
          id: editing.id,
          title,
          description,
          links: readyLinks,
          files: payloadFiles,
          removeUrls: removedUrls,
        });
      } else {
        catalog = await createAdminGalleryPost({
          categoryId,
          title,
          description,
          links: readyLinks,
          files: payloadFiles,
        });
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
    setFormOpen(true);
    setEditing(post);
    setPostTitle(post.title || '');
    setPostDesc(post.description || '');
    const existingLinks = galleryPostLinks(post);
    setLinks(
      existingLinks.length
        ? existingLinks.map(item => ({url: item.url, name: item.label || ''}))
        : [emptyLink()],
    );
    setFiles([]);
    setRemovedUrls([]);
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
        {formOpen
          ? editing
            ? 'Edit this post. You can add more photos, videos, audio, documents, and links. Title, description, files, and links are optional.'
            : 'Add photos, videos, audio, documents, and links in one post. Then tap Post to gallery.'
          : canAddSubcategory
            ? 'Create a subcategory if you need one. Tap Add post to add a post in this category. Every post has Edit.'
            : 'Tap Add post to add a post here. Posted items stay on this screen with the date. Every post has Edit.'}
      </Text>

      {canAddSubcategory && !formOpen ? (
        <>
          <Text style={styles.section}>Create subcategory</Text>
          <Text style={styles.label}>Title (optional)</Text>
          <TextInput
            style={styles.input}
            value={subTitle}
            onChangeText={setSubTitle}
            placeholder="Subcategory title"
            placeholderTextColor={Colors.placeholder}
          />
          <Text style={styles.label}>Description (optional)</Text>
          <TextInput
            style={[styles.input, styles.area]}
            value={subDescription}
            onChangeText={setSubDescription}
            placeholder="Subcategory description"
            placeholderTextColor={Colors.placeholder}
            multiline
          />
          <View style={styles.pickRow}>
            <TouchableOpacity
              style={styles.pickHalf}
              onPress={() => void pickSubPhoto('icon')}>
              <Text style={styles.pickText}>
                {subIcon ? 'Change icon' : 'Add icon (optional)'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.pickHalf}
              onPress={() => void pickSubPhoto('image')}>
              <Text style={styles.pickText}>
                {subImage ? 'Change image' : 'Add image (optional)'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.previewRow}>
            {subIcon ? (
              <Image source={{uri: subIcon.uri}} style={styles.iconPreview} />
            ) : null}
            {subImage ? (
              <Image source={{uri: subImage.uri}} style={styles.imagePreview} />
            ) : null}
          </View>
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={() => void saveSubcategory()}
            disabled={savingSub}>
            {savingSub ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.saveText}>Create subcategory</Text>
            )}
          </TouchableOpacity>

          <Text style={styles.section}>Subcategories</Text>
          {loading ? (
            <ActivityIndicator color={Colors.templeGold} />
          ) : subcategories.length === 0 ? (
            <Text style={styles.empty}>No subcategories yet.</Text>
          ) : (
            subcategories.map(item => {
              const cover = categoryCover(item);
              return (
                <View key={item.id} style={styles.subCard}>
                  <TouchableOpacity
                    style={styles.subMain}
                    onPress={() =>
                      navigation.push('AdminGalleryCategory', {
                        categoryId: item.id,
                        title: categoryLabel(item, 'Subcategory'),
                      })
                    }>
                    {cover ? (
                      <Image source={{uri: cover}} style={styles.subCover} />
                    ) : (
                      <View style={[styles.subCover, styles.coverFallback]}>
                        <Text>🖼️</Text>
                      </View>
                    )}
                    <View style={styles.copy}>
                      <Text style={styles.cardTitle}>
                        {item.title || 'Untitled subcategory'}
                      </Text>
                      {item.description ? (
                        <Text style={styles.cardDesc} numberOfLines={2}>
                          {item.description}
                        </Text>
                      ) : null}
                      <Text style={styles.open}>Open subcategory</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeSubcategory(item)}>
                    <Text style={styles.delete}>Delete</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}

        </>
      ) : null}

      {!formOpen ? (
        <TouchableOpacity
          style={styles.addPostBtn}
          onPress={() => {
            resetForm();
            setFormOpen(true);
          }}>
          <Text style={styles.saveText}>Add post</Text>
        </TouchableOpacity>
      ) : null}

      {formOpen ? (
        <>
      {editing
        ? galleryPostFiles(editing)
            .filter(file => !removedUrls.includes(file.url))
            .map(file => (
              <View key={file.url} style={styles.batchRow}>
                {file.kind === 'image' ? (
                  <Image source={{uri: file.url}} style={styles.previewThumb} />
                ) : (
                  <View style={[styles.previewThumb, styles.mediaThumb]}>
                    <Text style={styles.mediaIcon}>
                      {file.kind === 'video'
                        ? '▶'
                        : file.kind === 'audio'
                          ? '♪'
                          : '📄'}
                    </Text>
                  </View>
                )}
                <View style={styles.copy}>
                  <Text style={styles.cardTitle}>
                    {file.kind === 'image'
                      ? 'Photo'
                      : file.kind === 'video'
                        ? 'Video'
                        : file.kind === 'audio'
                          ? 'Audio'
                          : 'Document'}
                  </Text>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {file.fileName}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    setRemovedUrls(current =>
                      current.includes(file.url)
                        ? current
                        : [...current, file.url],
                    )
                  }>
                  <Text style={styles.delete}>Remove</Text>
                </TouchableOpacity>
              </View>
            ))
        : null}

      <View style={styles.iconRow}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => void pickPhotos()}>
          <Text style={styles.iconGlyph}>🖼️</Text>
          <Text style={styles.iconLabel}>Photo</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => void pickVideos()}>
          <Text style={styles.iconGlyph}>▶</Text>
          <Text style={styles.iconLabel}>Video</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => void pickAudios()}>
          <Text style={styles.iconGlyph}>♪</Text>
          <Text style={styles.iconLabel}>Audio</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => void pickDocuments()}>
          <Text style={styles.iconGlyph}>📄</Text>
          <Text style={styles.iconLabel}>Document</Text>
        </TouchableOpacity>
      </View>

      {files.length > 0 ? (
        <View style={styles.batch}>
          <Text style={styles.batchTitle}>
            {files.length} file{files.length === 1 ? '' : 's'} ready for this post
          </Text>
          {files.map((file, index) => (
            <View key={`${file.uri}-${index}`} style={styles.batchRow}>
              {file.kind === 'image' ? (
                <Image source={{uri: file.uri}} style={styles.previewThumb} />
              ) : (
                <View style={[styles.previewThumb, styles.mediaThumb]}>
                  <Text style={styles.mediaIcon}>
                    {file.kind === 'video'
                      ? '▶'
                      : file.kind === 'audio'
                        ? '♪'
                        : '📄'}
                  </Text>
                </View>
              )}
              <View style={styles.copy}>
                <Text style={styles.cardTitle}>
                  {file.kind === 'image'
                    ? 'Photo'
                    : file.kind === 'video'
                      ? 'Video'
                      : file.kind === 'audio'
                        ? 'Audio'
                        : 'Document'}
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
      {links.map((item, index) => (
        <View key={`link-${index}`}>
          <Text style={styles.label}>
            {index === 0 ? 'Link (optional)' : `Link ${index + 1} (optional)`}
          </Text>
          <TextInput
            style={styles.input}
            value={item.url}
            onChangeText={value =>
              setLinks(current =>
                current.map((row, rowIndex) =>
                  rowIndex === index ? {...row, url: value} : row,
                ),
              )
            }
            placeholder="https://"
            placeholderTextColor={Colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Text style={styles.label}>Link name (optional)</Text>
          <TextInput
            style={styles.input}
            value={item.name}
            onChangeText={value =>
              setLinks(current =>
                current.map((row, rowIndex) =>
                  rowIndex === index ? {...row, name: value} : row,
                ),
              )
            }
            placeholder="Name shown to users"
            placeholderTextColor={Colors.placeholder}
          />
          {index > 0 ? (
            <TouchableOpacity
              onPress={() =>
                setLinks(current => current.filter((_, rowIndex) => rowIndex !== index))
              }>
              <Text style={styles.delete}>Remove link</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      <TouchableOpacity
        style={[styles.pickBtn, styles.pickBtnAlt]}
        onPress={() => setLinks(current => [...current, emptyLink()])}>
        <Text style={styles.pickText}>Add link</Text>
      </TouchableOpacity>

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
      <TouchableOpacity style={styles.cancelBtn} onPress={resetForm}>
        <Text style={styles.cancelText}>
          {editing ? 'Cancel edit' : 'Cancel'}
        </Text>
      </TouchableOpacity>
        </>
      ) : null}

      <Text style={styles.section}>Posts</Text>
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} />
      ) : posts.length === 0 ? (
        <Text style={styles.empty}>No posts in this category yet.</Text>
      ) : (
        posts.map(post => (
          <View key={post.id} style={styles.card}>
            {galleryCoverFile(post) ? (
              <Image
                source={{uri: galleryCoverFile(post)?.url}}
                style={styles.thumb}
              />
            ) : (
              <View style={[styles.thumb, styles.mediaThumb]}>
                <Text style={styles.mediaIcon}>
                  {post.kind === 'video'
                    ? '▶'
                    : post.kind === 'audio'
                      ? '♪'
                      : post.kind === 'document'
                        ? '📄'
                        : '↗'}
                </Text>
              </View>
            )}
            <View style={styles.copy}>
              <Text style={styles.cardTitle}>
                {post.title ||
                  galleryPostLinks(post)[0]?.label ||
                  post.kind.toUpperCase()}
              </Text>
              {post.description ? (
                <Text style={styles.cardDesc} numberOfLines={2}>
                  {post.description}
                </Text>
              ) : null}
              {galleryPostLinks(post).length ? (
                <Text style={styles.cardDesc} numberOfLines={1}>
                  {galleryPostLinks(post)
                    .map(link => link.label || link.url)
                    .join(' · ')}
                </Text>
              ) : null}
              {galleryPostFiles(post).some(file => file.kind === 'document') ? (
                <Text style={styles.cardDesc} numberOfLines={1}>
                  {galleryPostFiles(post)
                    .filter(file => file.kind === 'document')
                    .map(file => file.fileName)
                    .join(' · ')}
                </Text>
              ) : null}
              {formatPostDate(post.createdAt) ? (
                <Text style={styles.date}>{formatPostDate(post.createdAt)}</Text>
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
  addPostBtn: {
    marginTop: 8,
    backgroundColor: Colors.templeGold,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  iconRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    marginBottom: 4,
  },
  iconBtn: {
    flex: 1,
    minHeight: 58,
    borderRadius: 12,
    backgroundColor: Colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  iconGlyph: {fontSize: 18, color: Colors.sacredBrown, fontWeight: '800'},
  iconLabel: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  date: {
    marginTop: 4,
    color: Colors.leafGreen,
    fontSize: 12,
    fontWeight: '700',
  },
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
  pickRow: {flexDirection: 'row', gap: 8, marginTop: 12},
  pickHalf: {
    flex: 1,
    backgroundColor: Colors.iconBackground,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  previewRow: {flexDirection: 'row', gap: 10, marginTop: 10},
  iconPreview: {width: 48, height: 48, borderRadius: 24},
  imagePreview: {width: 96, height: 64, borderRadius: 10},
  subCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 10,
    marginBottom: 10,
  },
  subMain: {flexDirection: 'row', alignItems: 'center'},
  subCover: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: Colors.iconBackground,
  },
  coverFallback: {alignItems: 'center', justifyContent: 'center'},
  open: {marginTop: 4, color: Colors.templeGold, fontWeight: '700'},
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
