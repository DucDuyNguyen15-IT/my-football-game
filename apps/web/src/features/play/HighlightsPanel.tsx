/**
 * Danh sách highlight ở màn kết quả (trận máy + PvP) và modal xem lại 3D với 3 góc camera (F16).
 * Tách thành component riêng để tránh đụng nhiều vào `screens.tsx`.
 */
import { useCallback, useEffect, useState } from 'react';
import type { MatchSetup } from '@pitch/sim';
import type { GraphicsSettings } from '../../game/bridge';
import { MatchCanvas } from '../../game/MatchCanvas';
import type { HighlightClip, HighlightKind } from '../../game/render/highlights';
import {
  DEFAULT_REPLAY_CAMERA,
  REPLAY_CAMERA_MODES,
  nextReplayCamera,
  replayCameraModeForKey,
  type ReplayCameraMode,
} from '../../game/render/replay';
import { playerNumber } from '../../game/render/view';
import { DEFAULT_GRAPHICS } from '../../game/render/quality';
import type { TranslationKey } from '../../i18n/i18n';
import { useI18n } from '../../i18n/I18nContext';
import { formatClock } from './hud';
import './highlights.css';

const KIND_KEY: Record<HighlightKind, TranslationKey> = {
  goal: 'hl.kind.goal',
  save: 'hl.kind.save',
  shot_on_target: 'hl.kind.shot_on_target',
};

const CAM_KEY: Record<ReplayCameraMode, TranslationKey> = {
  broadcast: 'replay.cam.broadcast',
  behind_goal: 'replay.cam.behind_goal',
  follow_ball: 'replay.cam.follow_ball',
};

export interface HighlightsPanelProps {
  highlights: readonly HighlightClip[];
  setup: MatchSetup;
  playerNames?: Readonly<Record<string, string>>;
  teamNames?: { home: string; away: string };
  graphics?: GraphicsSettings;
  avatarSeeds?: ReadonlyMap<string, string>;
}

function clockOf(clip: HighlightClip): string {
  return formatClock({ minute: clip.minute, addedMinute: clip.addedMinute, addedMinutes: null });
}

export function HighlightsPanel({
  highlights,
  setup,
  playerNames,
  teamNames,
  graphics = DEFAULT_GRAPHICS,
  avatarSeeds,
}: HighlightsPanelProps) {
  const { t } = useI18n();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const nameOf = (id: string | null) =>
    id ? (playerNames?.[id] ?? `#${playerNumber(id)}`) : '—';
  const teamOf = (team: 'home' | 'away') =>
    teamNames?.[team] ?? t(team === 'home' ? 'hud.homeUpper' : 'hud.awayUpper');

  const active = selectedIdx !== null ? highlights[selectedIdx] : undefined;

  return (
    <section className="panel hl-panel" aria-labelledby="hl-title">
      <div className="hl-panel__head">
        <h2 id="hl-title" className="panel__title">
          {t('hl.title')}
          {highlights.length > 0 && <span className="meta"> · {highlights.length}</span>}
        </h2>
      </div>
      {highlights.length === 0 ? (
        <p className="muted hl-panel__empty">{t('hl.empty')}</p>
      ) : (
        <ul className="hl-list" aria-label={t('hl.listAria')}>
          {highlights.map((clip, i) => {
            const kindLabel = t(KIND_KEY[clip.kind]);
            const clock = clockOf(clip);
            const who = nameOf(clip.playerId);
            const ownTag = clip.ownGoal ? ` ${t('result.ownGoal')}` : '';
            const teamLabel = teamOf(clip.team);
            return (
              <li key={clip.id} className="hl-item">
                <span className="display num hl-item__clock">{clock}</span>
                <span className={`hl-item__kind hl-item__kind--${clip.kind}`}>{kindLabel}</span>
                <span className="hl-item__who">
                  <span className={`hl-item__sw result__sw--${clip.team}`} aria-hidden="true" />
                  <span className="sr-only">{teamLabel} </span>
                  <span>
                    {who}
                    {ownTag}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  aria-label={t('hl.watchAria', { clock, kind: kindLabel, player: who })}
                  onClick={() => setSelectedIdx(i)}
                >
                  {t('hl.watchBtn')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {active && selectedIdx !== null && (
        <HighlightModal
          clip={active}
          index={selectedIdx}
          total={highlights.length}
          setup={setup}
          playerLabel={nameOf(active.playerId)}
          kindLabel={t(KIND_KEY[active.kind])}
          clock={clockOf(active)}
          graphics={graphics}
          avatarSeeds={avatarSeeds}
          onClose={() => setSelectedIdx(null)}
          onStep={(delta) =>
            setSelectedIdx((idx) =>
              idx === null ? null : (idx + delta + highlights.length) % highlights.length,
            )
          }
        />
      )}
    </section>
  );
}

function HighlightModal({
  clip,
  index,
  total,
  setup,
  playerLabel,
  kindLabel,
  clock,
  graphics,
  avatarSeeds,
  onClose,
  onStep,
}: {
  clip: HighlightClip;
  index: number;
  total: number;
  setup: MatchSetup;
  playerLabel: string;
  kindLabel: string;
  clock: string;
  graphics: GraphicsSettings;
  avatarSeeds?: ReadonlyMap<string, string>;
  onClose: () => void;
  onStep: (delta: number) => void;
}) {
  const { t } = useI18n();
  const [camMode, setCamMode] = useState<ReplayCameraMode>(DEFAULT_REPLAY_CAMERA);
  const [restartSeq, setRestartSeq] = useState(0);
  const [doneKey, setDoneKey] = useState<string | null>(null);
  const clipKey = `${clip.id}:${restartSeq}`;
  const done = doneKey === clipKey;

  const selectCam = useCallback((mode: ReplayCameraMode) => {
    setCamMode(mode);
  }, []);

  const replayAgain = useCallback(() => {
    setRestartSeq((s) => s + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.repeat) return;
      if (e.code === 'KeyC') {
        e.preventDefault();
        setCamMode((m) => nextReplayCamera(m));
        return;
      }
      if (e.code === 'KeyR') {
        e.preventDefault();
        replayAgain();
        return;
      }
      const picked = replayCameraModeForKey(e.code);
      if (picked) {
        e.preventDefault();
        selectCam(picked);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, replayAgain, selectCam]);

  return (
    <div
      className="scrim hl-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hl-modal-title"
    >
      <div className="hl-modal__box">
        <header className="hl-modal__head">
          <div className="hl-modal__meta">
            <span className="display num hl-modal__clock">{clock}</span>
            <h3 id="hl-modal-title" className="display hl-modal__title">
              {kindLabel}
            </h3>
            <span className="muted">
              {playerLabel}
              {clip.ownGoal ? ` ${t('result.ownGoal')}` : ''}
            </span>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onClose}>
            {t('common.close')}
          </button>
        </header>

        <div className="hl-modal__stage">
          <MatchCanvas
            setup={setup}
            graphics={graphics}
            avatarSeeds={avatarSeeds}
            replayClip={clip}
            replayCameraMode={camMode}
            replayRestartSeq={restartSeq}
            onReplayDone={() => setDoneKey(clipKey)}
          />
        </div>

        <footer className="hl-modal__controls">
          <div className="seg" role="group" aria-label={t('replay.camGroupAria')}>
            {REPLAY_CAMERA_MODES.map((mode, idx) => {
              const on = camMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  className={`seg__opt${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => selectCam(mode)}
                >
                  {idx + 1} {t(CAM_KEY[mode])}
                </button>
              );
            })}
          </div>
          <div className="hl-modal__actions">
            {total > 1 && (
              <>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => onStep(-1)}
                >
                  {t('hl.prevBtn')}
                </button>
                <span className="muted num">
                  {index + 1}/{total}
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => onStep(1)}
                >
                  {t('hl.nextBtn')}
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn btn--sm ${done ? 'btn--primary' : 'btn--secondary'}`}
              onClick={replayAgain}
            >
              {t('hl.replayBtn')}
            </button>
          </div>
          <span className="sr-only" aria-live="polite">
            {t('replay.camChanged', { cam: t(CAM_KEY[camMode]) })}
          </span>
        </footer>
      </div>
    </div>
  );
}
