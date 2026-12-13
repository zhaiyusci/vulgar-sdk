import {matchFileType} from '@platejs/media/react';

/** Use the same MIME/extension recognition as the image insertion plugin. */
export function isImageFile(file:File):boolean {
  try {
    return matchFileType(file, ['image']) === 'image';
  } catch {
    return false;
  }
}

export function imageFiles(files:FileList):FileList {
  const images = Array.from(files).filter(isImageFile);
  if (images.length === files.length) return files;
  const transfer = new DataTransfer();
  for (const image of images) transfer.items.add(image);
  return transfer.files;
}
