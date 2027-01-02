import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isIos } from './webPlatform';

/**
 * Hands a text file to the user: the share sheet in the native apps and in the web app on iOS
 * (save to Files, Drive, mail, ...), or a download in other browsers. Resolves with false if the user
 * closed the web share sheet without choosing anything.
 */
export async function shareTextFile(
  filename: string,
  contents: string,
  mimeType = 'application/json',
): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: contents,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({ title: filename, url: written.uri, dialogTitle: 'Save backup' });
    return true;
  }
  const file = new File([contents], filename, { type: mimeType });
  // Installed web apps on iOS have no download manager; the share sheet offers "Save to Files".
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      const closedByUser = error instanceof DOMException && error.name === 'AbortError';
      if (!closedByUser) throw error;
      return false;
    }
    return true;
  }
  const url = URL.createObjectURL(file);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return true;
}

/** Lets the user pick a file and returns its text, or null if the picker was dismissed. */
export function pickTextFile(accept = 'application/json,.json'): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then(resolve, reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
