/** Trang Lịch sử trận (FR-021): trận đã kết thúc của mình, phân biệt máy / PvP xếp hạng / PvP giao hữu. */
import { Link } from 'react-router';
import type { MatchHistoryItem } from '@pitch/shared';
import { useMatchHistory } from '../../api/matches';
import './history.css';
import { useI18n } from '../../i18n/I18nContext';
import { formatNumber } from '../../i18n/i18n';

const MODE_TAG = {
  cpu: 'tag',
  pvp_ranked: 'tag tag--accent',
  pvp_friendly: 'tag tag--info',
} as const;
const OUTCOME_TAG = {
  win: 'tag tag--success',
  shootout_win: 'tag tag--success',
  draw: 'tag',
  loss: 'tag tag--danger',
  shootout_loss: 'tag tag--danger',
} as const;

function Row({ m }: { m: MatchHistoryItem }) {
  const { locale, t } = useI18n();
  const level = m.difficulty === 'hard' ? t('home.leadHard') : t('home.leadEasy');
  return (
    <li className="panel history__row">
      <span className={MODE_TAG[m.mode]}>{t(`history.mode.${m.mode}`, { level })}</span>
      <span className="history__opp">
        {m.opponent ? t('history.vs', { name: m.opponent }) : ''}
      </span>
      <b className="num history__score">
        {m.goalsFor} - {m.goalsAgainst}
      </b>
      <span className={OUTCOME_TAG[m.outcome]}>{t(`history.outcome.${m.outcome}`)}</span>
      <span className="num history__reward">
        {m.reward > 0 ? t('history.reward', { n: formatNumber(m.reward, locale) }) : ''}
      </span>
      <time className="history__time" dateTime={m.finishedAt}>
        {new Date(m.finishedAt).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')}
      </time>
    </li>
  );
}

export function HistoryPage() {
  const { t } = useI18n();
  const q = useMatchHistory();
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="history">
      <h1 className="h1">{t('history.title')}</h1>
      {q.isPending && (
        <div aria-busy="true">
          <span className="sr-only" role="status">
            {t('common.loading')}
          </span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skel skel--line history__skel" />
          ))}
        </div>
      )}
      {q.isError && (
        <div role="alert">
          <p>{t('history.loadError')}</p>
          <button type="button" className="btn btn--secondary" onClick={() => void q.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}
      {q.isSuccess && items.length === 0 && (
        <div className="panel history__empty">
          <p>{t('history.empty')}</p>
          <Link to="/" className="btn btn--primary">
            {t('history.emptyCta')}
          </Link>
        </div>
      )}
      {items.length > 0 && (
        <ul className="history__list">
          {items.map((m) => (
            <Row key={m.id} m={m} />
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <button
          type="button"
          className={`btn btn--ghost${q.isFetchingNextPage ? ' is-loading' : ''}`}
          disabled={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          <span className="btn__label">{t('history.more')}</span>
        </button>
      )}
    </div>
  );
}
