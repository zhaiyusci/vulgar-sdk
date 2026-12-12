import {parseVideoUrl} from '@platejs/media';

const videoExtension = /\.(?:mp4|m4v|webm|mov|ogv|avi|mkv|flv|wmv|mpg|mpeg|3gp|m3u8|mpd)(?:[?#]|$)/i;
export function isVideoFile(file:File):boolean {
  return /^video\//i.test(file.type) || (!file.type || file.type === 'application/octet-stream') && videoExtension.test(file.name);
}
export function withoutVideoFiles(files:FileList):FileList {
  if (!Array.from(files).some(isVideoFile)) return files;
  const accepted = new DataTransfer();
  for (const file of Array.from(files)) {
    if (!isVideoFile(file)) accepted.items.add(file);
  }
  return accepted.files;
}
export function isVideoUrl(url:string):boolean {
  if (/^data:video\//i.test(url) || videoExtension.test(url) || parseVideoUrl(url)) return true;
  try {
    // Cover canonical provider URLs as well as embed, shorts and privacy-enhanced links.
    return /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com|dai\.ly|youku\.com|coub\.com|twitch\.tv)$/.test(new URL(url, 'https://local.invalid/').hostname);
  } catch {
    return false;
  }
}
