/** Bảng THAY NGƯỜI tự ẩn sau `SUB_BOARD_MS`. Web test chạy môi trường node (không DOM) nên giả hook React. */
/* eslint-disable react-hooks/rules-of-hooks -- hook chạy tay với React giả */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ slots: [] as unknown[], next: 0 }));
vi.mock('react', async (importActual) => {
  const slot = <T>(init: () => T) => {
    const i = store.next++;
    if (!(i in store.slots)) store.slots[i] = init();
    return [i, store.slots[i] as T] as const;
  };
  return {
    ...(await importActual<typeof import('react')>()),
    useState: (init: unknown) => {
      const [i, value] = slot(() => init);
      const set = (v: unknown) => {
        store.slots[i] = typeof v === 'function' ? v(store.slots[i]) : v;
      };
      return [value, set];
    },
    useRef: (init: unknown) => slot(() => ({ current: init }))[1],
    useCallback: (fn: unknown) => fn,
    useEffect: () => {},
  };
});
vi.mock('../../i18n/I18nContext', () => ({ useI18n: () => ({ locale: 'vi' }) }));
// Trạng thái trận ở đây chính là snapshot HUD: chỉ cần danh sách thay người.
vi.mock('./hud', () => ({
  toHudSnapshot: (state: unknown) => state,
  sameHud: () => false,
  hudEvents: () => [],
}));

import { SUB_BOARD_MS, useMatchHud } from './matchShared';

const render = () => {
  store.next = 0;
  return useMatchHud();
};
const sub = (inNumber: number) => ({ team: 'home', inNumber, outNumber: 7 });
const push = (...substitutions: unknown[]) =>
  render().updateHud({ stoppage: null, substitutions } as never);

describe('useMatchHud: bảng THAY NGƯỜI', () => {
  beforeEach(() => {
    store.slots = [];
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('hiện khi có lượt thay mới, ẩn đúng sau SUB_BOARD_MS', () => {
    push();
    expect(render().subBoard).toBeNull();
    push(sub(12));
    expect(render().subBoard).toMatchObject({ inNumber: 12, outNumber: 7 });
    vi.advanceTimersByTime(SUB_BOARD_MS - 1);
    expect(render().subBoard).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(render().subBoard).toBeNull();
  });

  it('lượt thay sau không bị hẹn giờ của lượt trước ẩn sớm', () => {
    push();
    push(sub(12));
    vi.advanceTimersByTime(SUB_BOARD_MS - 1000);
    push(sub(12), sub(13));
    vi.advanceTimersByTime(1000);
    expect(render().subBoard).toMatchObject({ inNumber: 13 });
  });
});
