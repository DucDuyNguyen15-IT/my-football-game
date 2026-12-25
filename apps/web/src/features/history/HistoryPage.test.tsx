import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { MatchHistoryItem } from '@pitch/shared';
import { vi as viDict } from '../../i18n/vi';

const hook = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock('../../api/matches', () => ({ useMatchHistory: () => hook.state }));

import { HistoryPage } from './HistoryPage';

const item = (over: Partial<MatchHistoryItem>): MatchHistoryItem => ({
  id: 'm1',
  finishedAt: '2026-12-10T08:00:00.000Z',
  mode: 'cpu',
  difficulty: 'hard',
  opponent: null,
  goalsFor: 2,
  goalsAgainst: 1,
  outcome: 'win',
  reward: 50,
  ...over,
});

const setPages = (items: MatchHistoryItem[]) => {
  hook.state = {
    isPending: false,
    isError: false,
    isSuccess: true,
    hasNextPage: false,
    data: { pages: [{ items, nextCursor: null }] },
  };
};
const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <HistoryPage />
    </MemoryRouter>,
  );

describe('HistoryPage', () => {
  beforeEach(() => {
    hook.state = {};
  });

  it('phân biệt trận máy / PvP xếp hạng / PvP giao hữu, hiện tên đối thủ PvP', () => {
    setPages([
      item({ id: 'a', mode: 'cpu', difficulty: 'hard' }),
      item({
        id: 'b',
        mode: 'pvp_ranked',
        difficulty: null,
        opponent: 'binh',
        outcome: 'loss',
        reward: 0,
      }),
      item({
        id: 'c',
        mode: 'pvp_friendly',
        difficulty: null,
        opponent: 'chau',
        outcome: 'draw',
        reward: 0,
      }),
    ]);
    const html = render();
    // So theo từng dòng để bắt được cả việc tráo nhãn giữa các chế độ.
    const [cpu, ranked, friendly] = html.split('<li').slice(1);
    expect(cpu).toContain(`Đấu máy · ${viDict['home.leadHard']}`);
    expect(ranked).toContain(viDict['history.mode.pvp_ranked']);
    expect(ranked).toContain('vs binh');
    expect(friendly).toContain(viDict['history.mode.pvp_friendly']);
    expect(friendly).toContain('vs chau');
    expect(html).toContain(viDict['history.outcome.win']);
    expect(html).toContain(viDict['history.outcome.loss']);
    expect(html).toContain('+50 xu');
    // Trận máy không có tên đối thủ; trận không thưởng không hiện "+0 xu".
    expect(html.match(/vs /g)).toHaveLength(2);
    expect(html).not.toContain('+0 xu');
  });

  it('trang rỗng: lời nhắn và nút đá trận đầu tiên về trang chủ', () => {
    setPages([]);
    const html = render();
    expect(html).toContain(viDict['history.empty']);
    expect(html).toMatch(/href="\/"[^>]*>Đá trận đầu tiên</);
    expect(html).not.toContain('history__list');
  });

  it('đang tải và lỗi tải', () => {
    hook.state = { isPending: true, isError: false, isSuccess: false };
    expect(render()).toContain('aria-busy="true"');
    hook.state = { isPending: false, isError: true, isSuccess: false };
    const html = render();
    expect(html).toContain(viDict['history.loadError']);
    expect(html).toContain(viDict['common.retry']);
  });
});
