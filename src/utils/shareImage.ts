import { Platform, Share } from 'react-native';

/**
 * An image made ready ahead of the tap that shares it: browsers only allow sharing files
 * straight from a tap, so nothing may be downloaded between the tap and the share.
 */
export type PreparedImage = { file?: File; uri?: string; mimeType: string } | null;

/** Downloads an image for sharing. Null when this device/build cannot share files. */
export async function prepareShareImage(url: string): Promise<PreparedImage> {
  if (!url) return null;
  try {
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { canShare?: (d: unknown) => boolean }) : null;
      if (!nav?.share || !nav.canShare) return null;
      const blob = await (await fetch(url)).blob();
      const mimeType = blob.type || 'image/jpeg';
      const file = new File([blob], `event.${mimeType.split('/')[1]?.split('+')[0] || 'jpg'}`, { type: mimeType });
      return nav.canShare({ files: [file] }) ? { file, mimeType } : null;
    }
    // Native modules are loaded lazily: an older installed build may not include them.
    const { File: FsFile, Paths } = await import('expo-file-system');
    const saved = await FsFile.downloadFileAsync(url, new FsFile(Paths.cache, 'invite-event-image.jpg'), { idempotent: true });
    return { uri: saved.uri, mimeType: 'image/jpeg' };
  } catch (err) {
    console.warn('[shareImage] image not prepared:', err);
    return null;
  }
}

/**
 * Opens the share sheet with the image and the text. Returns false when it could not, so the
 * caller can fall back to a text-only share. On Android the share sheet carries the image only,
 * so the text is put on the clipboard for the member to paste as the caption.
 */
export async function shareImageWithText(image: PreparedImage, text: string): Promise<{ shared: boolean; textCopied: boolean }> {
  if (!image) return { shared: false, textCopied: false };
  try {
    if (Platform.OS === 'web') {
      // Called first thing in the tap handler, before any await.
      await navigator.share({ files: [image.file as File], text });
      return { shared: true, textCopied: false };
    }
    if (Platform.OS === 'ios') {
      await Share.share({ url: image.uri, message: text });
      return { shared: true, textCopied: false };
    }
    const Sharing = await import('expo-sharing');
    if (!(await Sharing.isAvailableAsync())) return { shared: false, textCopied: false };
    const Clipboard = await import('expo-clipboard');
    await Clipboard.setStringAsync(text);
    await Sharing.shareAsync(image.uri as string, { mimeType: image.mimeType, dialogTitle: 'Share invite' });
    return { shared: true, textCopied: true };
  } catch (err) {
    // The member closing the share sheet is not a failure.
    if ((err as { name?: string })?.name === 'AbortError') return { shared: true, textCopied: false };
    console.warn('[shareImage] share failed:', err);
    return { shared: false, textCopied: false };
  }
}
