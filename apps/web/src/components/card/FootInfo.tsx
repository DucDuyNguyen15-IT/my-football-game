import type { Card } from '@pitch/shared';
import { useI18n } from '../../i18n/I18nContext';

const FOOT_KEYS = { right: 'foot.right', left: 'foot.left', both: 'foot.both' } as const;

/** Chân thuận (Phải / Trái / Hai chân), chân nghịch x★ (2–5) và kỹ thuật x★ (1–5) của thẻ. */
export function FootInfo({ card }: { card: Pick<Card, 'foot' | 'weakFoot' | 'skillMoves'> }) {
  const { t } = useI18n();
  return (
    <dl className="foot-info">
      <div>
        <dt className="label">{t('foot.label')}</dt>
        <dd>{t(FOOT_KEYS[card.foot])}</dd>
      </div>
      <div>
        <dt className="label">{t('foot.weakLabel')}</dt>
        <dd aria-label={t('foot.weakAria', { n: card.weakFoot })}>
          <span aria-hidden="true">
            {card.weakFoot}
            {'★'}
          </span>
        </dd>
      </div>
      <div>
        <dt className="label">{t('skill.label')}</dt>
        <dd aria-label={t('skill.aria', { n: card.skillMoves })}>
          <span aria-hidden="true">
            {card.skillMoves}
            {'★'}
          </span>
        </dd>
      </div>
    </dl>
  );
}
