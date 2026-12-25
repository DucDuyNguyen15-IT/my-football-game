import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS } from '../../game/render/quality';
import { I18nProvider } from '../../i18n/I18nContext';
import { PreMatch } from './PreMatch';
import { PauseMenu } from './screens';

function renderWithProviders(node: ReturnType<typeof createElement>, locale: 'vi' | 'en' = 'vi') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(
        MemoryRouter,
        null,
        createElement(I18nProvider, { initialLocale: locale, children: node }),
      ),
    ),
  );
}

describe('tuỳ chọn tốc độ trận (F18)', () => {
  it('PreMatch hiện đủ 4 tốc độ, dùng nhóm ARIA và aria-pressed đúng tốc độ đang chọn (vi/en)', () => {
    const viHtml = renderWithProviders(
      createElement(PreMatch, { initialSpeed: 1.25, onContinue: () => {} }),
      'vi',
    );
    expect(viHtml).toContain('aria-labelledby="pm-speed-label"');
    expect(viHtml).toContain('Tốc độ trận');
    expect(viHtml).toContain('0,75×');
    expect(viHtml).toContain('1×');
    expect(viHtml).toMatch(/aria-pressed="true"[^>]*>1,25×<\/button>/);
    expect(viHtml).toContain('1,5×');

    const enHtml = renderWithProviders(
      createElement(PreMatch, { initialSpeed: 1.5, onContinue: () => {} }),
      'en',
    );
    expect(enHtml).toContain('Match speed');
    expect(enHtml).toContain('0.75×');
    expect(enHtml).toMatch(/aria-pressed="true"[^>]*>1.5×<\/button>/);
  });

  it('PauseMenu chỉ hiển thị tốc độ đã chốt, không có nút đổi tốc độ giữa trận', () => {
    const noop = () => {};
    const html = renderWithProviders(
      createElement(PauseMenu, {
        hud: { half: 1, clock: "12'" },
        matchSpeed: 1.5,
        graphics: DEFAULT_GRAPHICS,
        onGraphics: noop,
        onResume: noop,
        onQuit: noop,
        subs: {
          allowed: false,
          left: 3,
          formation: '2-3-1',
          options: { onPitch: [], bench: [] },
          onSubstitute: noop,
        },
      }),
      'vi',
    );
    expect(html).toContain('Tạm dừng · H1 12&#x27; · 1,5×');
    expect(html).not.toContain('pm-speed-label');
  });
});
