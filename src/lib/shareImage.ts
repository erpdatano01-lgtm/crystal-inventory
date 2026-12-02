/**
 * Synchronous dataURL -> File conversion + Web Share API Level 2 helper.
 *
 * Converting via toDataURL() synchronously inside the tap handler guarantees
 * iOS Safari preserves the user-gesture token so `navigator.share({ files })`
 * reliably opens the native iOS Share Sheet (AirDrop to Mac, Save to Photos, LINE).
 */

export function dataUrlToFileSync(dataUrl: string, filename: string): File {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mime });
}

export async function shareImageFileOrDownload(
  file: File,
  meta?: { title?: string; text?: string }
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;

  if (nav && typeof nav.share === 'function') {
    const shareData: ShareData = {
      files: [file],
      title: meta?.title,
      text: meta?.text,
    };

    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;

    if (canShareFiles) {
      try {
        await nav.share(shareData);
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to download on unexpected share errors
      }
    }
  }

  // Fallback for desktop browsers without Web Share Level 2 file support
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}
