import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMatch, starterLikeTeam, cpuEasyTeam } from '@pitch/sim';
import type { Card } from '@pitch/shared';
import { subOptions } from './hud';
import { SubstitutionPanel, type PauseSubs } from './SubstitutionPanel';

const state = createMatch({
  home: starterLikeTeam,
  away: cpuEasyTeam,
  difficulty: 'easy',
  seed: 1,
});
const card: Card = {
  id: 'c-P2',
  code: 'DF-0001',
  name: 'Mamassa Okeyaté',
  nickname: 'Đá tảng',
  position: 'DF',
  rarity: 'silver',
  stats: starterLikeTeam.players[1]!.stats,
  ovr: 71,
  avatarSeed: '10d062c0',
  foot: 'right',
  weakFoot: 3,
  skillMoves: 3,
};
const home = starterLikeTeam.players.map((p) => (p.slot === 'P2' ? { ...p, cardId: card.id } : p));
const panel = (over: Partial<PauseSubs> = {}) =>
  renderToStaticMarkup(
    <SubstitutionPanel
      subs={{
        allowed: true,
        left: 3,
        formation: '2-3-1',
        options: subOptions(state, home, new Map([[card.id, card]])),
        onSubstitute: () => {},
        onCancel: () => {},
        ...over,
      }}
    />,
  );

describe('thay người trên sơ đồ (spec F12)', () => {
  it('hiện 7 ô trên sân + hàng dự bị, dùng thẻ như màn Đội hình', () => {
    const html = panel();
    expect(html.match(/aria-label="Trên sân ô /g)).toHaveLength(7);
    expect(html.match(/aria-label="Dự bị: /g)).toHaveLength(state.bench.home.length);
    expect(html).toContain('card card--sm r-silver');
    expect(html).toContain('Mamassa Okeyaté');
    expect(html).not.toContain('Sẽ thay khi bóng chết');
  });

  it('lệnh chờ hiện ở ô người ra, có nút Hủy đọc được; dự bị đó bị khoá', () => {
    const bench = state.bench.home.find((b) => b.position !== 'GK')!;
    const html = panel({ pending: { outId: 'home-P2', benchSlot: bench.slot } });
    expect(html).toContain('Sẽ thay khi bóng chết');
    expect(html).toContain('aria-label="Hủy lệnh: ');
    expect(html).toContain('đang chờ vào sân');
    expect(html.match(/aria-label="Trên sân ô /g)).toHaveLength(6);
  });

  it('hết lượt: mọi ô bị khoá', () => {
    const buttons = panel({ left: 0 }).match(/<button[^>]*class="sq-slot__btn"[^>]*>/g)!;
    expect(buttons.every((b) => b.includes('disabled=""'))).toBe(true);
  });
});
