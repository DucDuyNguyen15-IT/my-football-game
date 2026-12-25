/**
 * Cài đặt bình luận viên (chữ + giọng + âm lượng), lưu localStorage như cài đặt đồ hoạ.
 * Thuần (không React/DOM) để test trực tiếp trong Node.
 */
export const COMMENTARY_STORAGE_KEY = 'pitch.commentary';

export interface CommentarySettings {
  textEnabled: boolean;
  voiceEnabled: boolean;
  /** Âm lượng 0…1. */
  volume: number;
}

export const DEFAULT_COMMENTARY_SETTINGS: CommentarySettings = {
  textEnabled: true,
  voiceEnabled: true,
  volume: 0.85,
};

function clampVolume(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_COMMENTARY_SETTINGS.volume;
  return Math.min(1, Math.max(0, v));
}

export function parseCommentarySettings(raw: string | null): CommentarySettings {
  if (!raw) return { ...DEFAULT_COMMENTARY_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<CommentarySettings> | null;
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_COMMENTARY_SETTINGS };
    return {
      textEnabled:
        typeof parsed.textEnabled === 'boolean'
          ? parsed.textEnabled
          : DEFAULT_COMMENTARY_SETTINGS.textEnabled,
      voiceEnabled:
        typeof parsed.voiceEnabled === 'boolean'
          ? parsed.voiceEnabled
          : DEFAULT_COMMENTARY_SETTINGS.voiceEnabled,
      volume: clampVolume(parsed.volume),
    };
  } catch {
    return { ...DEFAULT_COMMENTARY_SETTINGS };
  }
}

export function loadCommentarySettings(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): CommentarySettings {
  if (!storage) return { ...DEFAULT_COMMENTARY_SETTINGS };
  try {
    return parseCommentarySettings(storage.getItem(COMMENTARY_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_COMMENTARY_SETTINGS };
  }
}

export function saveCommentarySettings(
  settings: CommentarySettings,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      COMMENTARY_STORAGE_KEY,
      JSON.stringify({
        textEnabled: Boolean(settings.textEnabled),
        voiceEnabled: Boolean(settings.voiceEnabled),
        volume: clampVolume(settings.volume),
      }),
    );
  } catch {
    // Bị chặn storage hoặc đầy bộ nhớ: chỉ áp dụng cho phiên này.
  }
}
