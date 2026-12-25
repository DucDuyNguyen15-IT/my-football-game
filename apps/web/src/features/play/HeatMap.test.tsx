import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HEAT_COLS, HEAT_ROWS } from '@pitch/sim';
import { HeatMap } from './HeatMap';
import { vi as viDict } from '../../i18n/vi';

const cells = new Array<number>(HEAT_COLS * HEAT_ROWS).fill(0);
const grid = (index: number) => cells.with(index, 4);

describe('HeatMap', () => {
  it('chưa có dữ liệu', () => {
    for (const heat of [undefined, { home: cells, away: cells }]) {
      const html = renderToStaticMarkup(<HeatMap heat={heat} side="home" />);
      expect(html).toContain(viDict['heat.empty']);
      expect(html).not.toContain('<svg');
    }
  });

  it('đội mình tấn công lên: ô col lớn nhất nằm trên cùng, có chú giải và mô tả', () => {
    // Người chơi phía away: xem lưới away.
    const html = renderToStaticMarkup(
      <HeatMap side="away" heat={{ home: grid(0), away: grid(cells.length - 1) }} />,
    );
    expect(html).toContain('y="4" width="11.5" height="11" data-level="5"');
    expect(html).not.toContain('rotate(180');
    expect(html).toContain('phần sân tấn công 100%');
    expect(html).toContain(viDict['heat.up']);
    expect(html).toContain(viDict['heat.less']);
    expect(html).toMatch(/aria-label="Bản đồ nhiệt Đội mình\./);
    expect(html).not.toContain('<details open');
  });
});
