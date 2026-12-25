import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DEFAULT_MATCH_SPEED, type MatchSpeed } from '@pitch/shared';
import type { MatchSetup } from '@pitch/sim';
import type { GraphicsSettings, MatchBridge } from './bridge';
import { DEFAULT_GRAPHICS } from './render/quality';
import { MatchRenderer } from './three/MatchRenderer';
import type { HighlightClip } from './render/highlights';
import type { ReplayCameraMode } from './render/replay';
import type { NetMatch } from '../features/pvp/useNetMatch';
import { useI18n } from '../i18n/I18nContext';

/**
 * Ranh giới React ↔ Three.js (ADR-0003, ADR-0009): tạo renderer khi mount, huỷ hẳn (canvas, WebGL
 * context, listener phím) khi unmount để vào/ra trận nhiều lần không rò tài nguyên.
 * Đổi `graphics` không tạo lại trận.
 */
export function MatchCanvas({
  setup,
  bridge,
  graphics = DEFAULT_GRAPHICS,
  avatarSeeds,
  net,
  speed = DEFAULT_MATCH_SPEED,
  replayClip,
  replayCameraMode,
  replayRestartSeq = 0,
  onReplayDone,
}: {
  setup: MatchSetup;
  bridge?: MatchBridge;
  graphics?: GraphicsSettings;
  avatarSeeds?: ReadonlyMap<string, string>;
  /** PvP: vẽ state từ client WS thay vì tự chạy sim. */
  net?: NetMatch;
  /** Tốc độ trận máy (chốt từ lúc bắt đầu trận); PvP luôn 1×. */
  speed?: MatchSpeed;
  /** Chế độ chỉ xem lại một pha highlight (từ modal màn kết quả). */
  replayClip?: HighlightClip;
  /** Góc camera phát lại (chế độ `replayClip`). */
  replayCameraMode?: ReplayCameraMode;
  /** Tăng số này để phát lại clip từ đầu mà không tạo lại WebGL context. */
  replayRestartSeq?: number;
  onReplayDone?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<MatchRenderer | null>(null);
  const graphicsRef = useRef(graphics);
  const avatarSeedsRef = useRef(avatarSeeds);
  const speedRef = useRef(speed);
  const replayClipRef = useRef(replayClip);
  const replayCamRef = useRef(replayCameraMode);
  const onReplayDoneRef = useRef(onReplayDone);
  const [failed, setFailed] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    onReplayDoneRef.current = onReplayDone;
  }, [onReplayDone]);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;
    let renderer: MatchRenderer;
    try {
      renderer = new MatchRenderer(
        parent,
        setup,
        bridge,
        graphicsRef.current,
        avatarSeedsRef.current,
        net,
        speedRef.current,
        replayClipRef.current,
        () => onReplayDoneRef.current?.(),
      );
      if (replayCamRef.current) renderer.setReplayCameraMode(replayCamRef.current);
    } catch (err) {
      // Không có WebGL (tắt tăng tốc phần cứng, hết context): báo lỗi thay vì trắng cả app (C4 G4).
      console.error(err);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lỗi từ hệ ngoài (WebGL), chỉ một lần
      setFailed(true);
      return;
    }
    rendererRef.current = renderer;
    return () => {
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [setup, bridge, net]);

  useEffect(() => {
    graphicsRef.current = graphics;
    rendererRef.current?.setGraphics(graphics);
  }, [graphics]);

  useEffect(() => {
    avatarSeedsRef.current = avatarSeeds;
    rendererRef.current?.setAvatarSeeds(avatarSeeds);
  }, [avatarSeeds]);

  useEffect(() => {
    replayClipRef.current = replayClip;
    if (replayClip) rendererRef.current?.loadHighlight(replayClip);
  }, [replayClip, replayRestartSeq]);

  useEffect(() => {
    replayCamRef.current = replayCameraMode;
    if (replayCameraMode) rendererRef.current?.setReplayCameraMode(replayCameraMode);
  }, [replayCameraMode]);

  if (failed) {
    return (
      <div className="screen-msg" role="alert">
        <p>{t('match.webglError')}</p>
        <Link to="/" className="btn btn--secondary">
          {t('nav.home')}
        </Link>
      </div>
    );
  }
  return (
    <div
      ref={hostRef}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
    />
  );
}
