import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../../i18n/I18nContext';
import { CommentaryBanner, CommentarySettingsPanel } from './CommentaryHud';

describe('CommentaryBanner', () => {
  it('hiện chữ bình luận, tên/số áo và có vùng aria-live polite', () => {
    const html = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'vi',
        children: createElement(CommentaryBanner, {
          textEnabled: true,
          active: {
            id: 1,
            category: 'goal',
            lineId: 'goal_01',
            subject: 'Minh',
            text: 'Vào! Cú dứt điểm quá lạnh lùng, mành lưới đã rung lên!',
          },
        }),
      }),
    );
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('hud-commentary--goal');
    expect(html).toContain('Minh');
    expect(html).toContain('Vào! Cú dứt điểm quá lạnh lùng');
  });

  it('tắt chữ thì ẩn hộp và để rỗng vùng aria-live', () => {
    const html = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'vi',
        children: createElement(CommentaryBanner, {
          textEnabled: false,
          active: {
            id: 2,
            category: 'foul',
            lineId: 'foul_01',
            subject: '#4',
            text: 'Trọng tài đã cắt còi.',
          },
        }),
      }),
    );
    expect(html).not.toContain('hud-commentary');
    expect(html).toMatch(/aria-live="polite"[^>]*><\/div>/);
  });
});

describe('CommentarySettingsPanel', () => {
  it('hiện đủ 3 tuỳ chọn ở vi và báo chỉ có giọng Việt ở en', () => {
    const viHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'vi',
        children: createElement(CommentarySettingsPanel, {
          settings: { textEnabled: true, voiceEnabled: true, volume: 0.7 },
          onChange: () => {},
        }),
      }),
    );
    expect(viHtml).toContain('Hiện chữ bình luận');
    expect(viHtml).toContain('Giọng bình luận viên');
    expect(viHtml).toContain('Âm lượng bình luận');
    expect(viHtml).toContain('70%');

    const enHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: createElement(CommentarySettingsPanel, {
          settings: { textEnabled: true, voiceEnabled: true, volume: 0.5 },
          onChange: () => {},
        }),
      }),
    );
    expect(enHtml).toContain('Show commentary text');
    expect(enHtml).toContain('Voice commentary is Vietnamese only.');
    expect(enHtml).toContain('disabled=""');
  });
});
