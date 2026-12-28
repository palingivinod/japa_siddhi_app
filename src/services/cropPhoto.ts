import {Alert, Keyboard} from 'react-native';
import ImageCropPicker, {type Image} from 'react-native-image-crop-picker';

import type {PickedPhoto} from './profilePhoto';

/**
 * Admin photo picking with a free-shape crop step.
 *
 * The crop runs on the full-size photo, and only then is it shrunk to 1600 px
 * for upload. The older pickers shrink to 800 px first, which would make
 * banners and reward photos look soft.
 */

const CROP_OPTIONS = {
  freeStyleCropEnabled: true,
  includeBase64: false,
  compressImageMaxWidth: 1600,
  compressImageMaxHeight: 1600,
  compressImageQuality: 0.85,
  cropperToolbarTitle: 'Crop photo',
  cropperChooseText: 'Done',
  cropperCancelText: 'Cancel',
} as const;

/** The picker reports a user cancel as an error code such as E_PICKER_CANCELLED. */
const isCancel = (error: any) =>
  typeof error?.code === 'string' && error.code.includes('CANCEL');

const toFileUri = (path: string) =>
  /^(file|content):\/\//i.test(path) ? path : `file://${path}`;

const toPickedPhoto = (image: Image): PickedPhoto => {
  const type = image.mime || 'image/jpeg';
  const ext = type.includes('png')
    ? 'png'
    : type.includes('webp')
      ? 'webp'
      : 'jpg';
  return {
    uri: toFileUri(image.path),
    type,
    fileName: image.filename || `photo-${Date.now()}.${ext}`,
  };
};

/** Opens the crop screen for one photo file and returns the cropped result. */
const cropFile = async (path: string): Promise<PickedPhoto> => {
  const cropped = await ImageCropPicker.openCropper({
    ...CROP_OPTIONS,
    path,
    mediaType: 'photo',
  });
  return toPickedPhoto(cropped);
};

/**
 * One photo from camera or gallery, then cropped. Resolves null when the
 * admin cancels at any step.
 */
export const pickCroppedPhoto = (labels: {
  title: string;
  camera: string;
  gallery: string;
  cancel: string;
}): Promise<PickedPhoto | null> =>
  new Promise((resolve, reject) => {
    let started = false;
    let settled = false;

    const finish = (value: PickedPhoto | null) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    };

    const run = async (source: 'camera' | 'gallery') => {
      started = true;
      try {
        const picked =
          source === 'camera'
            ? await ImageCropPicker.openCamera({mediaType: 'photo'})
            : await ImageCropPicker.openPicker({
                mediaType: 'photo',
                multiple: false,
              });
        const single = Array.isArray(picked) ? picked[0] : picked;
        if (!single?.path) {
          finish(null);
          return;
        }
        finish(await cropFile(single.path));
      } catch (error) {
        if (isCancel(error)) {
          finish(null);
        } else {
          fail(error);
        }
      }
    };

    // Keyboard + alert together can crash on some Android devices.
    Keyboard.dismiss();
    setTimeout(() => {
      Alert.alert(
        labels.title,
        undefined,
        [
          {text: labels.camera, onPress: () => run('camera')},
          {text: labels.gallery, onPress: () => run('gallery')},
          {text: labels.cancel, style: 'cancel', onPress: () => finish(null)},
        ],
        {
          cancelable: true,
          onDismiss: () => {
            if (!started) {
              finish(null);
            }
          },
        },
      );
    }, 80);
  });

/** One camera photo, then cropped. Resolves null when cancelled. */
export const takeCroppedPhoto = async (): Promise<PickedPhoto | null> => {
  try {
    const shot = await ImageCropPicker.openCamera({mediaType: 'photo'});
    return shot?.path ? await cropFile(shot.path) : null;
  } catch (error) {
    if (isCancel(error)) {
      return null;
    }
    throw error;
  }
};

/**
 * Several gallery photos (at most `limit`), each cropped in turn. Cancelling a
 * crop skips that photo and keeps the others.
 */
export const pickAndCropPhotos = async (
  limit: number,
): Promise<PickedPhoto[]> => {
  const max = Math.max(1, Math.min(10, Math.floor(limit)));
  let images: Image[] = [];
  try {
    const result = (await ImageCropPicker.openPicker({
      mediaType: 'photo',
      multiple: true,
      // maxFiles is enforced by iOS only, so the list is also cut below.
      maxFiles: max,
      includeBase64: false,
    })) as Image | Image[];
    images = Array.isArray(result) ? result : [result];
  } catch (error) {
    if (isCancel(error)) {
      return [];
    }
    throw error;
  }

  const cropped: PickedPhoto[] = [];
  for (const image of images.slice(0, max)) {
    if (!image?.path) {
      continue;
    }
    try {
      cropped.push(await cropFile(image.path));
    } catch (error) {
      if (isCancel(error)) {
        continue;
      }
      throw error;
    }
  }
  return cropped;
};
