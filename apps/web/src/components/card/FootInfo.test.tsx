import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FootInfo } from './FootInfo';

describe('<FootInfo> (spec F7)', () => {
  it('hiện chân thuận Phải / Trái / Hai chân và chân nghịch x★ kèm nhãn đọc màn hình', () => {
    const right = renderToStaticMarkup(
      <FootInfo card={{ foot: 'right', weakFoot: 3, skillMoves: 4 }} />,
    );
    expect(right).toContain('Chân thuận');
    expect(right).toContain('Phải');
    expect(right).toContain('Chân nghịch');
    expect(right).toContain('3★');
    expect(right).toContain('aria-label="Chân nghịch 3 trên 5 sao"');
    expect(right).toContain('aria-label="Kỹ thuật 4 trên 5 sao"');

    expect(
      renderToStaticMarkup(<FootInfo card={{ foot: 'left', weakFoot: 2, skillMoves: 4 }} />),
    ).toContain('Trái');
    const both = renderToStaticMarkup(
      <FootInfo card={{ foot: 'both', weakFoot: 5, skillMoves: 4 }} />,
    );
    expect(both).toContain('Hai chân');
    expect(both).toContain('5★');
  });
});
