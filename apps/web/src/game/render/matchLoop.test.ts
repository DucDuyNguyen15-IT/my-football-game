import { describe, expect, it } from 'vitest';
import { MATCH_SPEEDS } from '@pitch/shared';
import {
  cpuEasyTeam,
  createMatch,
  NO_INPUT,
  starterLikeTeam,
  stateHash,
  step,
  TICK_DT,
} from '@pitch/sim';
import {
  advanceAccumulator,
  clampFrameDt,
  formatMatchSpeed,
  loadSavedMatchSpeed,
  MAX_FRAME_SEC,
  saveMatchSpeed,
} from './matchLoop';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } satisfies Storage;
}

describe('nhịp tick theo tốc độ trận (F18)', () => {
  it('chạy 10 giây thực ở các tốc độ tạo ra số tick đúng tỉ lệ (30/60/120 Hz)', () => {
    for (const fps of [30, 60, 120]) {
      const dt = 1 / fps;
      for (const speed of MATCH_SPEEDS) {
        let acc = 0;
        let totalTicks = 0;
        for (let f = 0; f < fps * 10; f++) {
          const r = advanceAccumulator(acc, dt, speed);
          acc = r.nextAccumulator;
          totalTicks += r.ticks;
        }
        const expected = Math.round(10 * 60 * speed);
        expect(Math.abs(totalTicks - expected), `fps=${fps}, speed=${speed}`).toBeLessThanOrEqual(
          1,
        );
      }
    }
  });

  it('kẹp dt khung hình treo quá MAX_FRAME_SEC để không chạy dồn', () => {
    expect(clampFrameDt(0)).toBe(0);
    expect(clampFrameDt(-10)).toBe(0);
    expect(clampFrameDt(16)).toBeCloseTo(0.016, 6);
    expect(clampFrameDt(5000)).toBe(MAX_FRAME_SEC);
  });

  it('cùng input chạy cùng số tick cho stateHash giống hệt ở mọi tốc độ', () => {
    const setup = {
      home: starterLikeTeam,
      away: cpuEasyTeam,
      difficulty: 'easy' as const,
      seed: 42,
    };
    const TARGET_TICKS = 180;
    const hashes = new Set<number>();
    for (const speed of MATCH_SPEEDS) {
      let state = createMatch(setup);
      let acc = 0;
      let ran = 0;
      while (ran < TARGET_TICKS) {
        const r = advanceAccumulator(acc, TICK_DT, speed);
        acc = r.nextAccumulator;
        for (let i = 0; i < r.ticks && ran < TARGET_TICKS; i++) {
          const input = {
            ...NO_INPUT,
            move: { x: ran % 60 < 30 ? 1 : 0, y: 0 },
            shoot: ran === 120,
          };
          state = step(state, input);
          ran++;
        }
      }
      hashes.add(stateHash(state));
    }
    expect(hashes.size).toBe(1);
  });
});

describe('lưu và định dạng tốc độ trận (F18)', () => {
  it('mặc định 1×, lưu và đọc lại hợp lệ, giá trị lạ rơi về 1×', () => {
    const store = memoryStorage();
    expect(loadSavedMatchSpeed(null)).toBe(1);
    expect(loadSavedMatchSpeed(store)).toBe(1);

    for (const s of MATCH_SPEEDS) {
      saveMatchSpeed(store, s);
      expect(loadSavedMatchSpeed(store)).toBe(s);
    }

    store.setItem('mfg.play.speed', '2');
    expect(loadSavedMatchSpeed(store)).toBe(1);
    store.setItem('mfg.play.speed', 'abc');
    expect(loadSavedMatchSpeed(store)).toBe(1);

    const broken = {
      ...store,
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } satisfies Storage;
    expect(loadSavedMatchSpeed(broken)).toBe(1);
    expect(() => saveMatchSpeed(broken, 1.5)).not.toThrow();
  });

  it('định dạng đúng dấu thập phân vi / en', () => {
    expect(formatMatchSpeed(0.75, 'vi')).toBe('0,75×');
    expect(formatMatchSpeed(1, 'vi')).toBe('1×');
    expect(formatMatchSpeed(1.25, 'vi')).toBe('1,25×');
    expect(formatMatchSpeed(1.5, 'vi')).toBe('1,5×');
    expect(formatMatchSpeed(0.75, 'en')).toBe('0.75×');
    expect(formatMatchSpeed(1.5, 'en')).toBe('1.5×');
  });
});
