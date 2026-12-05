/**
 * HUD trong trận (DESIGN.md §6.2), DOM đè lên canvas: bảng tỉ số, dải sự kiện, panel cầu thủ,
 * minimap. Chỉ hiển thị `HudSnapshot` / state mới nhất; không gọi sim.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { HALF_LENGTH, HALF_WIDTH, PENALTY_AREA_DEPTH, PENALTY_AREA_WIDTH } from '@pitch/sim';
import type { MatchState, TeamSide } from '@pitch/sim';
import { COLORS } from '../../game/render/colors';
import { positionName } from '../../components/card/rarity';
import { useI18n } from '../../i18n/I18nContext';
import type { HudEvent, HudSnapshot } from './hud';
import { teamLabel, shootoutScore, staminaLevel, stoppageLabel } from './hud';
import {
  MINIMAP_H,
  MINIMAP_HZ,
  MINIMAP_W,
  minimapFrame,
  toMinimap,
  type MinimapFrame,
} from './minimap';

/** Bảng tỉ số giữa trên (match.html): vạch màu đội, số bàn, hàng dưới là hiệp + phút / luân lưu. */
export function Scoreboard({
  hud,
  names,
}: {
  hud: HudSnapshot;
  names?: { home: string; away: string };
}) {
  const { locale, t } = useI18n();
  const pens = hud.shootout && shootoutScore(hud.shootout);
  const stoppageText =
    hud.stoppage !== null ? `, ${stoppageLabel(hud.stoppage, locale).toLowerCase()}` : '';
  return (
    <div
      className="hud-score"
      role="group"
      aria-label={t('hud.scoreboardAria', {
        home: hud.score.home,
        away: hud.score.away,
        half: hud.half,
        clock: hud.clock,
        stoppage: stoppageText,
      })}
    >
      <span className="hud-score__sw hud-score__sw--home" aria-hidden="true" />
      <span className="hud-score__team">{names?.home ?? t('hud.homeUpper')}</span>
      <span className="hud-score__goals">{hud.score.home}</span>
      <span className="hud-score__goals hud-score__goals--away">{hud.score.away}</span>
      <span className="hud-score__team">{names?.away ?? t('hud.awayUpper')}</span>
      <span className="hud-score__sw hud-score__sw--away" aria-hidden="true" />
      <span className="hud-score__clock">
        {pens ? (
          <>
            {t('hud.shootout')}{' '}
            <b className="num">
              {pens.home}–{pens.away}
            </b>
          </>
        ) : (
          <>
            {t('hud.halfPrefix', { half: hud.half })} · <b className="num">{hud.clock}</b>
            {hud.stoppage !== null && (
              <span className="num hud-score__added" title={stoppageLabel(hud.stoppage, locale)}>
                +{hud.stoppage}
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}

/**
 * Bảng bù giờ kiểu bảng điện của trọng tài thứ tư: hiện vài giây lúc hiệp bước vào bù giờ (`show`),
 * sau đó chỉ còn "+N" nhỏ cạnh đồng hồ. Vùng `aria-live` luôn có mặt và giữ câu "Bù giờ N phút" suốt
 * thời gian bù giờ, nên trình đọc màn hình đọc đúng một lần lúc bắt đầu.
 */
export function StoppageBoard({ minutes, show }: { minutes: number | null; show: boolean }) {
  const { locale, t } = useI18n();
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {minutes !== null ? stoppageLabel(minutes, locale) : ''}
      </span>
      {show && minutes !== null && (
        <div className="stoppage-board" aria-hidden="true">
          <span className="label stoppage-board__label">{t('hud.stoppageTitle')}</span>
          <span className="display num stoppage-board__num">+{minutes}</span>
          <span className="label stoppage-board__unit">{t('hud.stoppageUnit')}</span>
        </div>
      )}
    </>
  );
}

export interface SubBoardInfo {
  id: number;
  team: TeamSide;
  inNumber: number;
  outNumber: number;
}

/** Bảng "THAY NGƯỜI" cùng kiểu bảng bù giờ: #vào / #ra và tên đội. `aria-live` đọc câu sự kiện có sẵn ở EventStrip nên bảng ẩn với trình đọc. */
export function SubBoard({ info }: { info: SubBoardInfo | null }) {
  const { t } = useI18n();
  if (!info) return null;
  return (
    <div className="stoppage-board sub-board" aria-hidden="true">
      <span className="label stoppage-board__label">{t('hud.subBoardTitle')}</span>
      <span className="label stoppage-board__unit">{teamLabel(info.team)}</span>
      <span className="display num stoppage-board__num sub-board__num">
        <span className="sub-board__in">▲{info.inNumber}</span>{' '}
        <span className="sub-board__out">▼{info.outNumber}</span>
      </span>
    </div>
  );
}

/** Banner to giữa màn hình (VÀO!, HẾT HIỆP 1): một component cho cả đá với máy và PvP. */
export function BigBanner({ text, detail, ms }: { text: string; detail?: string; ms: number }) {
  return (
    <div
      className="goal-banner"
      aria-hidden="true"
      style={{ '--banner-ms': `${ms}ms` } as CSSProperties}
    >
      <span className="display goal-banner__text">{text}</span>
      {detail && <span className="display num goal-banner__detail">{detail}</span>}
    </div>
  );
}

const MAX_DOTS = 5;

/** Một chấm mỗi lượt sút (đủ 5 chấm, chưa sút thì rỗng); sudden death thì hiện thêm chấm. */
function KickDots({ kicks }: { kicks: boolean[] }) {
  const { t } = useI18n();
  const n = Math.max(MAX_DOTS, kicks.length);
  return (
    <span className="so-row__dots">
      {Array.from({ length: n }, (_, i) => {
        const k = kicks[i];
        const state = k === undefined ? '' : k ? 'hit' : 'miss';
        const title =
          state === 'hit'
            ? t('hud.kickHit')
            : state === 'miss'
              ? t('hud.kickMiss')
              : t('hud.kickPending');
        return <span key={i} className={`dot${state ? ` ${state}` : ''}`} title={title} />;
      })}
    </span>
  );
}

/** Bảng luân lưu (match-shootout.html): mỗi đội một hàng chấm trúng/trượt/chưa sút + số bàn. */
export function ShootoutPanel({ shootout }: { shootout: NonNullable<HudSnapshot['shootout']> }) {
  const { locale, t } = useI18n();
  const score = shootoutScore(shootout);
  // Lượt đang đá: lượt kế của đội đang sút; bóng đang bay / đã xong thì lượt vừa đá.
  const round = shootout.turn
    ? shootout[shootout.turn].length + 1
    : Math.max(shootout.home.length, shootout.away.length);
  const turn = shootout.turn
    ? t('hud.shootoutKicking', { team: teamLabel(shootout.turn, locale) })
    : '';
  return (
    <section
      className="hud-panel so"
      aria-label={t('hud.shootoutAria', { home: score.home, away: score.away })}
    >
      <div className="so__head">
        <h2 className="h3">{t('hud.shootout')}</h2>
        <span className="label">
          {t('hud.shootoutTurn', {
            round: Math.max(1, round),
            total: Math.max(MAX_DOTS, round),
            turn,
          })}
        </span>
      </div>
      {(['home', 'away'] as const).map((team) => (
        <div key={team} className="so-row">
          <span className="display so-row__team">
            <span className={`so-row__sw so-row__sw--${team}`} aria-hidden="true" />
            {team === 'home' ? t('hud.homeUpper') : t('hud.awayUpper')}
          </span>
          <KickDots kicks={shootout[team]} />
          <span className="display num so-row__score">{score[team]}</span>
        </div>
      ))}
    </section>
  );
}

export interface ShownEvent extends HudEvent {
  id: number;
}

const EVENT_MARK: Record<HudEvent['kind'], string> = {
  goal: 'G',
  yellow: '▮',
  red: '▮',
  foul: '!',
  sub: '⇄',
  shootout: '●',
};

/** Dải sự kiện dưới bảng tỉ số (match-events.html), mỗi sự kiện hiện 3 giây. */
export function EventStrip({ events }: { events: ShownEvent[] }) {
  return (
    <ul className="hud-events" role="status" aria-live="polite">
      {events.map((e) => (
        <li key={e.id} className={`event-strip hud-event hud-event--${e.kind}`}>
          <span className="event-strip__mark" aria-hidden="true">
            {EVENT_MARK[e.kind]}
          </span>
          <span>{e.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Panel cầu thủ đang điều khiển (góc dưới-trái): số áo, vị trí, thanh thể lực. */
export function PlayerPanel({ controlled }: { controlled: HudSnapshot['controlled'] }) {
  const { locale, t } = useI18n();
  if (!controlled) return null;
  const level = staminaLevel(controlled.stamina);
  const posName = positionName(controlled.position, locale);
  return (
    <div className="hud-panel hud-player">
      <span className="display num hud-player__num">{controlled.number}</span>
      <div className="hud-player__body">
        <div className="hud-player__name">
          <span>{posName}</span>
          <abbr className={`pos pos--${controlled.position}`} title={posName}>
            {controlled.position}
          </abbr>
        </div>
        <div className="hud-player__stamina">
          <span className="label">{t('hud.stamina')}</span>
          <span
            className={`bar bar--thin hud-stamina hud-stamina--${level}`}
            role="meter"
            aria-label={t('hud.stamina')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={controlled.stamina}
          >
            <span
              className="bar__fill"
              style={{ '--v': `${controlled.stamina}%` } as CSSProperties}
            />
          </span>
          <span className="num hud-player__pct">{controlled.stamina}%</span>
        </div>
      </div>
    </div>
  );
}

/** Chú thích màu thanh lực (match.html, góc trên-trái) — thanh lực thật vẽ trên đầu cầu thủ. */
export function PowerLegend() {
  const { t } = useI18n();
  return (
    <div className="hud-legend">
      <span className="label">{t('hud.powerTitle')}</span>
      {(
        [
          ['pass', t('hud.powerPass')],
          ['through', t('hud.powerThrough')],
          ['shot', t('hud.powerShot')],
        ] as const
      ).map(([tone, text]) => (
        <span key={tone} className="hud-legend__row">
          <span className={`power hud-legend__bar--${tone}`} aria-hidden="true">
            <i />
          </span>
          {text}
        </span>
      ))}
    </div>
  );
}

const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const TEAM_CSS = { home: css(COLORS.team.home), away: css(COLORS.team.away) } as const;

/** Vạch sân: khung, đường giữa sân, hai vòng cấm. */
function drawPitch(ctx: CanvasRenderingContext2D): void {
  const a = toMinimap({ x: -HALF_LENGTH, y: -HALF_WIDTH });
  const b = toMinimap({ x: HALF_LENGTH, y: HALF_WIDTH });
  ctx.strokeStyle = 'rgb(232 240 230 / 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  const mid = toMinimap({ x: 0, y: 0 });
  ctx.beginPath();
  ctx.moveTo(mid.x, a.y);
  ctx.lineTo(mid.x, b.y);
  ctx.stroke();
  for (const side of [-1, 1]) {
    const p = toMinimap({ x: side * HALF_LENGTH, y: -PENALTY_AREA_WIDTH / 2 });
    const q = toMinimap({
      x: side * (HALF_LENGTH - PENALTY_AREA_DEPTH),
      y: PENALTY_AREA_WIDTH / 2,
    });
    ctx.strokeRect(Math.min(p.x, q.x), p.y, Math.abs(q.x - p.x), q.y - p.y);
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, frame: MinimapFrame): void {
  ctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);
  drawPitch(ctx);
  for (const p of frame.players) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.controlled ? 4 : 3, 0, Math.PI * 2);
    ctx.fillStyle = TEAM_CSS[p.team];
    ctx.fill();
    if (p.controlled) {
      ctx.strokeStyle = COLORS.text;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.arc(frame.ball.x, frame.ball.y, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = COLORS.bgCss;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/**
 * Minimap góc trên-phải: 14 chấm màu đội + bóng trắng, vẽ trên canvas 2D nhỏ ~10 lần/giây từ state
 * mới nhất (`stateRef`, renderer cập nhật mỗi khung hình) — không qua React state.
 */
export function Minimap({
  stateRef,
  side = 'home',
}: {
  stateRef: { readonly current: MatchState | null };
  side?: TeamSide;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(MINIMAP_W * dpr);
    canvas.height = Math.round(MINIMAP_H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const draw = () => {
      const state = stateRef.current;
      if (state) drawFrame(ctx, minimapFrame(state, side));
    };
    draw();
    const id = window.setInterval(draw, 1000 / MINIMAP_HZ);
    return () => window.clearInterval(id);
  }, [stateRef, side]);
  return (
    <div className="hud-panel hud-minimap">
      <canvas ref={canvasRef} style={{ width: MINIMAP_W, height: MINIMAP_H }} aria-hidden="true" />
    </div>
  );
}
