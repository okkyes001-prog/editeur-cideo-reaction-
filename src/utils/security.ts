const CONTROL_AND_BIDI_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export const MAX_SUBTITLE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Strips control characters and Unicode bidirectional override characters
 * that can spoof filenames or inject hidden formatting into UI strings.
 */
export function sanitizeDisplayText(
  raw: string,
  maxLength = 120,
  trimResult = true
): string {
  if (!raw) return '';
  const cleaned = raw.replace(CONTROL_AND_BIDI_RE, ' ');
  const sliced = cleaned.length <= maxLength ? cleaned : cleaned.slice(0, maxLength);
  return trimResult ? sliced.trim() : sliced;
}

/**
 * Validates URLs rendered into media/image tags or Canvas loaders,
 * blocking executable schemes such as javascript: or vbscript:.
 */
export function isSafeMediaUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.protocol === 'blob:' || parsed.protocol === 'https:') {
      return true;
    }
    if (parsed.protocol === 'data:') {
      return /^data:(image\/(png|jpeg|jpg|webp|gif|avif|bmp|svg\+xml)|audio\/|video\/)/i.test(
        trimmed
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates user-selected image files before generating a local object URL.
 */
export function isValidImageUpload(file: File): boolean {
  if (!file || file.size <= 0) return false;
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name)
  );
}

/**
 * Immediately stops all audio & video tracks on a MediaStream so hardware
 * camera/microphone indicators turn off right away.
 */
export function stopMediaStreamTracks(
  stream: MediaStream | null | undefined
): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    });
  } catch {
    // Ignore track iteration errors
  }
}
