import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, createMatch, starterLikeTeam, type MatchSetup } from '@pitch/sim';
import type { HighlightClip } from '../../game/render/highlights';
import { I18nProvider } from '../../i18n/I18nContext';
import { HighlightsPanel } from './HighlightsPanel';

const setup: MatchSetup = {
  home: starterLikeTeam,
  away: cpuEasyTeam,
  difficulty: 'easy',
  seed: 3,
};
const sampleState = createMatch(setup);

const clip = (over: Partial<HighlightClip>): HighlightClip => ({
  id: 'hl-1',
  kind: 'goal',
  team: 'home',
  playerId: 'home-P5',
  ownGoal: false,
  minute: 23,
  addedMinute: 0,
  eventTick: 1000,
  side: 1,
  goalIndex: 1,
  frames: [sampleState, sampleState],
  ...over,
});

function render(node: ReturnType<typeof createElement>, locale: 'vi' | 'en' = 'vi') {
  return renderToStaticMarkup(createElement(I18nProvider, { initialLocale: locale, children: node }));
}

describe('HighlightsPanel (F16)', () => {
  it('hiện trạng thái rỗng gọn khi trận chưa có highlight', () => {
    const html = render(createElement(HighlightsPanel, { highlights: [], setup }), 'vi');
    expect(html).toContain('Pha nổi bật');
    expect(html).toContain('Không có pha nổi bật nào được ghi nhận.');
  });

  it('liệt kê phút, loại pha, tên cầu thủ/số áo, phản lưới và aria-label đầy đủ (vi/en)', () => {
    const list: HighlightClip[] = [
      clip({ id: 'hl-1', kind: 'goal', playerId: 'home-P5', minute: 23 }),
      clip({ id: 'hl-2', kind: 'save', team: 'away', playerId: 'away-GK', minute: 45, addedMinute: 1 }),
      clip({
        id: 'hl-3',
        kind: 'shot_on_target',
        team: 'home',
        playerId: 'home-P2',
        ownGoal: false,
        minute: 78,
      }),
      clip({
        id: 'hl-4',
        kind: 'goal',
        team: 'away',
        playerId: 'home-P1',
        ownGoal: true,
        minute: 88,
      }),
    ];

    const viHtml = render(
      createElement(HighlightsPanel, {
        highlights: list,
        setup,
        playerNames: { 'home-P5': 'Vuketic' },
      }),
      'vi',
    );
    expect(viHtml).toContain('23&#x27;');
    expect(viHtml).toContain('45+1&#x27;');
    expect(viHtml).toContain('Bàn thắng');
    expect(viHtml).toContain('Cứu thua');
    expect(viHtml).toContain('Sút trúng đích');
    expect(viHtml).toContain('Vuketic');
    expect(viHtml).toContain('#1'); // fallback số áo cho away-GK
    expect(viHtml).toContain('(phản lưới)');
    expect(viHtml).toContain('aria-label="Xem lại Bàn thắng phút 23&#x27; của Vuketic"');

    const enHtml = render(
      createElement(HighlightsPanel, {
        highlights: list,
        setup,
        playerNames: { 'home-P5': 'Vuketic' },
      }),
      'en',
    );
    expect(enHtml).toContain('Highlights');
    expect(enHtml).toContain('Goal');
    expect(enHtml).toContain('Save');
    expect(enHtml).toContain('Shot on target');
    expect(enHtml).toContain('aria-label="Watch Goal at 23&#x27; by Vuketic"');
  });
});
