import type { CSSProperties, ReactNode } from 'react';
import type { Card, PlayerCard } from '@pitch/shared';
import { useI18n } from '../../i18n/I18nContext';
import { CardView } from './CardView';
import { FootInfo } from './FootInfo';
import { localizedStatsFor, positionName, rarityLabel, rarityPips } from './rarity';
import './cardDetail.css';

interface CardDetailProps {
  item: { pc: PlayerCard; card: Card };
  maxLevel: number;
  onClose: () => void;
  /** Nút hành động dưới cùng (Kho thẻ: ép / bán). */
  children?: ReactNode;
}

/** Chi tiết một thẻ: dùng chung cho Kho thẻ và kính lúp ở màn Đội hình. */
export function CardDetail({ item, maxLevel, onClose, children }: CardDetailProps) {
  const { locale, t } = useI18n();
  const { pc, card } = item;
  const stats = pc.effectiveStats;
  const posTitle = positionName(card.position, locale);
  const rLabel = rarityLabel(card.rarity, locale);
  return (
    <>
      <button
        type="button"
        className="btn btn--ghost btn--sm coll__close"
        aria-label={t('coll.closeDetailAria')}
        onClick={onClose}
      >
        ✕
      </button>
      <div className="coll__who">
        <CardView card={card} size="lg" level={pc.level} stats={stats} tilt />
        <div className="coll__who-info">
          <span className="label">{posTitle}</span>
          <h2 className="h2 coll__name">{card.name}</h2>
          <span className="muted coll__nick">“{card.nickname}”</span>
          <div className="coll__badges">
            <span className={`rarity r-${card.rarity}`}>
              <span className="rarity__pips" aria-hidden="true">
                {'◆'.repeat(rarityPips(card.rarity))}
              </span>
              {rLabel}
            </span>
            <span className={`pos pos--${card.position}`} title={posTitle}>
              {card.position}
            </span>
          </div>
          <FootInfo card={card} />
          {pc.inSquad && <span className="tag tag--info">{t('coll.inSquadTag')}</span>}
        </div>
      </div>

      <table className="table coll__stats">
        <tbody>
          {localizedStatsFor(card.position, locale).map((s) => (
            <tr key={s.key}>
              <td>
                <b className="display">{s.abbr}</b>
              </td>
              <td className="muted">{s.name}</td>
              <td className="coll__stat-bar">
                <div
                  className={`bar bar--thin${stats[s.key] >= 80 ? '' : ' bar--info'}`}
                  style={{ '--v': `${Math.min(100, stats[s.key])}%` } as CSSProperties}
                  aria-hidden="true"
                >
                  <div className="bar__fill" />
                </div>
              </td>
              <td className="r display coll__stat-n">{stats[s.key]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="coll__level">
        <span className="label">{t('coll.levelLabel')}</span>
        <div
          className="bar bar--segmented"
          role="img"
          aria-label={t('coll.levelAria', { level: pc.level, max: maxLevel })}
        >
          {Array.from({ length: maxLevel }, (_, i) => (
            <i key={i} className={i < pc.level ? 'on' : undefined} />
          ))}
        </div>
        <span className="display num coll__level-n">+{pc.level}</span>
      </div>
      {children}
    </>
  );
}
