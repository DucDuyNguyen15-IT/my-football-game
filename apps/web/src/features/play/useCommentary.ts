/**
 * Hook quản lý bình luận viên trong trận (chữ + giọng đọc TTS tiếng Việt).
 * Dùng chung cho cả trận máy (`PlayPage`) và PvP (`PvpMatchPage`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card } from '@pitch/shared';
import type { MatchState } from '@pitch/sim';
import { shortCardName } from '../../components/card/rarity';
import type { AnimEvent } from '../../game/render/animation';
import type { Locale } from '../../i18n/i18n';
import {
  CommentarySelector,
  detectCommentaryEvents,
  formatCommentarySubject,
  type ActiveCommentary,
} from './commentary';
import { createCommentaryAudioPlayer, type CommentaryAudioPlayer } from './commentaryAudio';
import {
  loadCommentarySettings,
  saveCommentarySettings,
  type CommentarySettings,
} from './commentarySettings';

interface MinimalTeamPlayers {
  readonly players: readonly { readonly slot: string; readonly cardId?: string }[];
}

/** Dựng map `team-slot` → tên ngắn từ danh mục thẻ; thiếu thẻ thì để trống (HUD tự hiện `#số_áo`). */
export function buildPlayerNamesMap(
  match: { readonly home: MinimalTeamPlayers; readonly away: MinimalTeamPlayers },
  catalog?: ReadonlyMap<string, Card>,
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const team of ['home', 'away'] as const) {
    for (const p of match[team].players) {
      const card = p.cardId ? catalog?.get(p.cardId) : undefined;
      if (card) names[`${team}-${p.slot}`] = shortCardName(card.name);
    }
  }
  return names;
}

export interface UseCommentaryOptions {
  locale: Locale;
  playerNames?: Readonly<Record<string, string>>;
  paused?: boolean;
}

export function useCommentary({ locale, playerNames, paused = false }: UseCommentaryOptions) {
  const [settings, setSettings] = useState<CommentarySettings>(loadCommentarySettings);
  const [active, setActive] = useState<ActiveCommentary | null>(null);

  const localeRef = useRef(locale);
  const settingsRef = useRef(settings);
  const namesRef = useRef(playerNames);
  const selectorRef = useRef<CommentarySelector | null>(null);
  const playerRef = useRef<CommentaryAudioPlayer | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(1);

  useEffect(() => {
    localeRef.current = locale;
    playerRef.current?.setSettings(settingsRef.current, locale);
  }, [locale]);

  useEffect(() => {
    namesRef.current = playerNames;
  }, [playerNames]);

  useEffect(() => {
    selectorRef.current = new CommentarySelector();
    const player = createCommentaryAudioPlayer({ baseUrl: import.meta.env.BASE_URL });
    player.setSettings(settingsRef.current, localeRef.current);
    playerRef.current = player;
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      player.dispose();
      playerRef.current = null;
      selectorRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (paused) playerRef.current?.stop();
  }, [paused]);

  const updateSettings = useCallback((next: CommentarySettings) => {
    settingsRef.current = next;
    setSettings(next);
    saveCommentarySettings(next);
    playerRef.current?.setSettings(next, localeRef.current);
  }, []);

  const onTickPair = useCallback(
    (prev: MatchState, curr: MatchState, anim: readonly AnimEvent[]) => {
      const selector = selectorRef.current;
      if (!selector) return;
      const events = detectCommentaryEvents(prev, curr, anim);
      if (events.length === 0) return;
      const chosen = selector.consider(events, performance.now());
      if (!chosen) return;

      const currentLocale = localeRef.current;
      const currentSettings = settingsRef.current;
      const id = nextIdRef.current++;
      const text = currentLocale === 'en' ? chosen.line.en : chosen.line.vi;
      const subject = formatCommentarySubject(chosen.event, namesRef.current);

      setActive({
        id,
        category: chosen.event.category,
        lineId: chosen.line.id,
        text,
        subject,
      });
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setActive((cur) => (cur?.id === id ? null : cur));
      }, chosen.showMs);

      if (currentLocale === 'vi' && currentSettings.voiceEnabled) {
        playerRef.current?.play(chosen.line.id);
      }
    },
    [],
  );

  return { active, settings, updateSettings, onTickPair };
}
