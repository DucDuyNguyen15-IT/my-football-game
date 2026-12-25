import { useState } from 'react';
import { HEAT_COLS, HEAT_ROWS, type MatchStats, type TeamSide } from '@pitch/sim';
import { ChalkPitch } from '../../components/ChalkPitch';
import { useI18n } from '../../i18n/I18nContext';
import './heatmap.css';

const LEVELS = 5;
// Phần trong đường biên của `ChalkPitch` (viewBox 100×140).
const CELL_W = 92 / HEAT_ROWS;
const CELL_H = 132 / HEAT_COLS;

/**
 * Bản đồ nhiệt sau trận (thu gọn mặc định). Đội `side` tấn công lên trên, đối phương tấn công
 * xuống. Độ đậm so với ô đông nhất của chính đội đang xem.
 */
export function HeatMap({ heat, side }: { heat?: MatchStats['heat']; side: TeamSide }) {
  const { t } = useI18n();
  const [opp, setOpp] = useState(false);
  const team: TeamSide = opp ? (side === 'home' ? 'away' : 'home') : side;
  const cells = heat?.[team] ?? [];
  const total = cells.reduce((a, b) => a + b, 0);
  const max = Math.max(...cells, 1);
  // Lưới lưu theo đội đang tấn công (col lớn = gần khung thành đối phương).
  const third = (i: number) => {
    const from = (i * cells.length) / 3;
    const sum = cells.slice(from, from + cells.length / 3).reduce((a, b) => a + b, 0);
    return Math.round((sum / total) * 100);
  };
  const dir = t(opp ? 'heat.down' : 'heat.up');
  const zones = total ? t('heat.zones', { def: third(0), mid: third(1), att: third(2) }) : '';

  return (
    <details className="panel heatmap">
      <summary>{t('heat.title')}</summary>
      {!heat || heat.home.every((n) => n === 0) ? (
        <p className="muted">{t('heat.empty')}</p>
      ) : (
        <div className="heatmap__body">
          <div
            className="heatmap__pitch"
            role="img"
            aria-label={t('heat.aria', { team: t(opp ? 'heat.opp' : 'heat.own'), dir, zones })}
          >
            <ChalkPitch />
            <svg viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true">
              <g transform={opp ? 'rotate(180 50 70)' : undefined}>
                {cells.map((n, i) => {
                  if (!n) return null;
                  const col = Math.floor(i / HEAT_ROWS);
                  return (
                    <rect
                      key={i}
                      x={4 + (i % HEAT_ROWS) * CELL_W}
                      y={4 + (HEAT_COLS - 1 - col) * CELL_H}
                      width={CELL_W}
                      height={CELL_H}
                      data-level={Math.ceil((n / max) * LEVELS)}
                    />
                  );
                })}
              </g>
            </svg>
          </div>
          <div className="heatmap__info">
            <div className="heatmap__tabs">
              {([false, true] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  className={`btn btn--sm ${opp === v ? 'btn--primary' : 'btn--secondary'}`}
                  aria-pressed={opp === v}
                  onClick={() => setOpp(v)}
                >
                  {t(v ? 'heat.opp' : 'heat.own')}
                </button>
              ))}
            </div>
            <span>{dir}</span>
            <span className="heatmap__legend">
              {t('heat.less')}
              {Array.from({ length: LEVELS }, (_, i) => (
                <i key={i} data-level={i + 1} aria-hidden="true" />
              ))}
              {t('heat.more')}
            </span>
            <span>{zones}</span>
            <span className="muted">{t('heat.note')}</span>
          </div>
        </div>
      )}
    </details>
  );
}
