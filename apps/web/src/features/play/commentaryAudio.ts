/**
 * Trình phát giọng bình luận tiếng Việt tải lười (lazy load) theo từng câu.
 * Tuân thủ luật autoplay: chỉ phát sau thao tác đầu tiên của người dùng.
 * Thiếu file hoặc lỗi phát thì bỏ qua êm, không ném lỗi ra UI.
 */
import type { Locale } from '../../i18n/i18n';
import { commentaryAudioUrl } from './commentary';
import { DEFAULT_COMMENTARY_SETTINGS, type CommentarySettings } from './commentarySettings';

export interface AudioElementLike {
  preload: string;
  volume: number;
  currentTime: number;
  src: string;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface AudioHostLike {
  navigator?: { userActivation?: { hasBeenActive?: boolean } };
  addEventListener(
    type: string,
    listener: () => void,
    options?: { once?: boolean; capture?: boolean },
  ): void;
  removeEventListener(type: string, listener: () => void, options?: { capture?: boolean }): void;
}

export interface CommentaryAudioPlayer {
  setSettings(settings: CommentarySettings, locale: Locale): void;
  play(lineId: string, opts?: { interrupt?: boolean }): void;
  stop(): void;
  dispose(): void;
}

export interface CommentaryAudioDeps {
  createAudio?: (src: string) => AudioElementLike;
  host?: AudioHostLike | null;
  baseUrl?: string;
}

const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

export function createCommentaryAudioPlayer(
  deps: CommentaryAudioDeps = {},
): CommentaryAudioPlayer {
  const createAudio =
    deps.createAudio ??
    ((src: string): AudioElementLike => {
      const a = new Audio(src);
      a.preload = 'none';
      return a;
    });
  const host: AudioHostLike | null =
    deps.host !== undefined ? deps.host : typeof window !== 'undefined' ? window : null;
  const baseUrl = deps.baseUrl ?? '/';

  const cache = new Map<string, AudioElementLike>();
  const failed = new Set<string>();
  const errorListeners = new Map<string, () => void>();
  let settings: CommentarySettings = { ...DEFAULT_COMMENTARY_SETTINGS };
  let locale: Locale = 'vi';
  let currentId: string | null = null;
  let current: AudioElementLike | null = null;
  let disposed = false;
  let unlocked = Boolean(host?.navigator?.userActivation?.hasBeenActive);

  const onUnlock = () => {
    unlocked = true;
    detachUnlock();
  };

  function detachUnlock(): void {
    if (!host) return;
    for (const ev of UNLOCK_EVENTS) {
      host.removeEventListener(ev, onUnlock, { capture: true });
    }
  }

  if (host && !unlocked) {
    for (const ev of UNLOCK_EVENTS) {
      host.addEventListener(ev, onUnlock, { once: true, capture: true });
    }
  }

  function stop(): void {
    if (!current) return;
    try {
      current.pause();
      current.currentTime = 0;
    } catch {
      // Bỏ qua lỗi từ media element nếu đã bị huỷ.
    }
    current = null;
    currentId = null;
  }

  function setSettings(next: CommentarySettings, nextLocale: Locale): void {
    settings = next;
    locale = nextLocale;
    if (locale !== 'vi' || !settings.voiceEnabled || settings.volume <= 0) {
      stop();
      return;
    }
    if (current) current.volume = settings.volume;
  }

  function getOrCreate(lineId: string): AudioElementLike | null {
    if (failed.has(lineId)) return null;
    const existing = cache.get(lineId);
    if (existing) return existing;
    try {
      const audio = createAudio(commentaryAudioUrl(lineId, baseUrl));
      const onError = () => {
        failed.add(lineId);
        cache.delete(lineId);
        errorListeners.delete(lineId);
        if (currentId === lineId) {
          current = null;
          currentId = null;
        }
      };
      audio.addEventListener('error', onError);
      errorListeners.set(lineId, onError);
      cache.set(lineId, audio);
      return audio;
    } catch {
      failed.add(lineId);
      return null;
    }
  }

  function play(lineId: string, opts?: { interrupt?: boolean }): void {
    if (disposed || locale !== 'vi' || !settings.voiceEnabled || settings.volume <= 0) return;
    if (!unlocked) return;
    if (current && currentId !== lineId) {
      if (opts?.interrupt === false) return;
      stop();
    } else if (current && currentId === lineId) {
      stop();
    }

    const audio = getOrCreate(lineId);
    if (!audio) return;
    audio.volume = settings.volume;
    try {
      audio.currentTime = 0;
    } catch {
      // Audio chưa sẵn sàng metadata thì bỏ qua reset currentTime.
    }
    current = audio;
    currentId = lineId;

    try {
      const result = audio.play();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          // Không đánh dấu failed vĩnh viễn ở đây vì có thể chỉ là AbortError khi bị câu khác ngắt.
          if (currentId === lineId) {
            current = null;
            currentId = null;
          }
        });
      }
    } catch {
      failed.add(lineId);
      current = null;
      currentId = null;
    }
  }

  function dispose(): void {
    disposed = true;
    stop();
    detachUnlock();
    for (const [id, audio] of cache) {
      const onError = errorListeners.get(id);
      if (onError) audio.removeEventListener('error', onError);
      try {
        audio.pause();
      } catch {
        // Không làm gì thêm khi dọn dẹp.
      }
    }
    cache.clear();
    errorListeners.clear();
  }

  return { setSettings, play, stop, dispose };
}
