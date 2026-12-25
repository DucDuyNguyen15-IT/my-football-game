import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DndContext } from '@dnd-kit/core';
import type { Card, PlayerCard } from '@pitch/shared';
import { CardDetail } from '../../components/card/CardDetail';
import { SlotCell } from './Lineup';

const stats = {
  pace: 88,
  shooting: 84,
  passing: 70,
  dribbling: 80,
  defending: 40,
  stamina: 75,
  reflexes: 10,
  handling: 10,
  positioning: 10,
  kicking: 10,
};
const card: Card = {
  id: 'c1',
  code: 'FW-0007',
  name: 'Rafinho Duarte',
  nickname: 'Raf',
  position: 'FW',
  rarity: 'gold',
  stats,
  ovr: 76,
  avatarSeed: 'a1b2c3d4',
  foot: 'left',
  weakFoot: 3,
  skillMoves: 3,
};
const pc: PlayerCard = {
  id: 'pc1',
  cardId: 'c1',
  level: 2,
  effectiveStats: stats,
  inSquad: true,
  luck: 0,
};

describe('kính lúp màn Đội hình (spec F9)', () => {
  it('chi tiết thẻ dùng chung với Kho thẻ: chân thuận, chỉ số, cấp ép; không kèm nút ép / bán', () => {
    const html = renderToStaticMarkup(
      <CardDetail item={{ pc, card }} maxLevel={5} onClose={() => {}} />,
    );
    expect(html).toContain('Rafinho Duarte');
    expect(html).toContain('Chân thuận');
    expect(html).toContain('Chân nghịch');
    expect(html).toContain('coll__stats');
    expect(html).toContain('+2');
    expect(html).toContain('aria-label="Đóng chi tiết"');
    expect(html).not.toContain('coll__actions');
    expect(html).not.toContain('Ép thẻ');
  });

  it('nút đi kèm ô nằm sau nút của ô (Tab từ thẻ tới được kính lúp)', () => {
    const html = renderToStaticMarkup(
      <DndContext>
        <SlotCell
          slot="P5"
          role="FW"
          label="Ô P5"
          selected
          onClick={() => {}}
          extra={<button type="button" aria-label="Xem chi tiết thẻ Rafinho Duarte" />}
        />
      </DndContext>,
    );
    expect(html.indexOf('aria-label="Ô P5"')).toBeGreaterThan(-1);
    expect(html.indexOf('Xem chi tiết thẻ')).toBeGreaterThan(html.indexOf('aria-label="Ô P5"'));
  });
});
