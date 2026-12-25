import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { dot, length, sub, vec2 } from './math/vec2';
import { HALF_LENGTH, HALF_WIDTH } from './pitch';
import { THROW_RUNUP_BACK, THROW_RUNUP_TICKS } from './rules/restarts';
import { TICK_RATE } from './tick';
import { NO_INPUT, type MatchState, type PlayerInput } from './types';

/* Ném biên của người chơi: xoay tại chỗ, kẹp ±80°, thanh lực, lấy đà; máy không ném ra ngoài. */

const setup = { home: starterLikeTeam, away: cpuEasyTeam, seed: 7, difficulty: 'easy' as const };
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
const run = (s: MatchState, input: PlayerInput, n: number) => {
  for (let i = 0; i < n; i++) s = step(s, input);
  return s;
};
const taker = (s: MatchState) => s.players.find((p) => p.id === s.restart!.takerId)!;

/** Người chơi được ném biên ở mép dưới (y > 0), đã vào vị trí và qua giai đoạn chuyển cảnh. */
function ready(): MatchState {
  let s: MatchState = {
    ...createMatch(setup),
    phase: 'play',
    ballDead: false,
    restart: null,
    lastTouchTeam: 'away',
    ball: { pos: vec2(5, HALF_WIDTH - 0.5), vel: vec2(0, 10), z: 0, vz: 0 },
  };
  for (let i = 0; i < 5 * TICK_RATE && !s.restart; i++) s = step(s, NO_INPUT);
  expect(s.restart).toMatchObject({ type: 'throw_in', team: 'home' });
  return run(s, NO_INPUT, 8 * TICK_RATE);
}

describe('ném biên của người chơi', () => {
  it('xoay hướng tại chỗ, không đổi vị trí người ném', () => {
    const s0 = ready();
    const pos0 = taker(s0).pos;
    const s1 = run(s0, press({ move: vec2(1, 0) }), 30);
    expect(s1.restart!.aim).toBeDefined();
    expect(s1.restart!.aim!.x).toBeGreaterThan(0.2);
    expect(taker(s1).pos).toEqual(pos0);
    expect(taker(s1).facing.x).toBeGreaterThan(0.2);
  });

  it('không xoay quá ±80° khỏi hướng vào sân', () => {
    const s0 = ready();
    for (const x of [1, -1]) {
      const s = run(s0, press({ move: vec2(x, 0) }), 4 * TICK_RATE);
      const aim = s.restart!.aim!;
      expect(dot(aim, vec2(0, -1))).toBeGreaterThanOrEqual(0.1736 - 1e-6);
      expect(Math.abs(aim.x)).toBeGreaterThan(0.98);
    }
  });

  it('lực thấp: nhả là ném ngay, tốc độ ~9 m/s, bóng rời tay trên đầu', () => {
    const s0 = ready();
    const s = step(run(s0, press({ pass: true }), 3), NO_INPUT);
    expect(s.phase).toBe('play');
    expect(s.ball.z).toBeGreaterThan(1.5);
    expect(length(s.ball.vel)).toBeCloseTo(9, 0);
    expect(s.restartToucher).toBe(s0.restart!.takerId);
  });

  it('lực cao: lùi ~2 m rồi chạy lại điểm ném, bóng rời tay sau 48 tick với tốc độ lớn hơn', () => {
    const s0 = ready();
    const home = taker(s0).pos;
    let s = run(s0, press({ pass: true }), 48);
    s = step(s, NO_INPUT); // nhả: vào lấy đà
    expect(s.phase).toBe('dead_ball');
    expect(s.restartToucher).toBeNull();
    let far = 0;
    for (let i = 1; i < THROW_RUNUP_TICKS; i++) {
      s = step(s, NO_INPUT);
      expect(s.phase).toBe('dead_ball');
      far = Math.max(far, length(sub(taker(s).pos, home)));
    }
    expect(far).toBeGreaterThan(THROW_RUNUP_BACK - 0.3);
    expect(taker(s).pos.y).toBeGreaterThan(home.y); // lùi ra phía ngoài đường biên
    s = step(s, NO_INPUT);
    expect(s.phase).toBe('play');
    expect(
      length(sub(s.players.find((p) => p.id === s0.restart!.takerId)!.pos, home)),
    ).toBeLessThan(0.2);
    expect(length(s.ball.vel)).toBeGreaterThan(17);
    expect(s.restartToucher).toBe(s0.restart!.takerId);
  });
});

describe('máy ném biên', () => {
  it('quét autopilot: không ném ra ngoài sân ngay', () => {
    let count = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      let s = createMatch({ ...setup, seed, halfLengthSec: 120, autopilot: true });
      for (let i = 0; i < 4 * 60 * TICK_RATE && s.phase !== 'full_time'; i++) {
        const prev = s;
        s = step(s, NO_INPUT);
        if (prev.restart?.type === 'throw_in' && !s.restart && s.phase === 'play') {
          count++;
          const base = vec2(0, -Math.sign(prev.restart.spot.y));
          expect(dot(s.ball.vel, base) / length(s.ball.vel)).toBeGreaterThan(0.15);
          expect(Math.abs(s.ball.pos.x)).toBeLessThan(HALF_LENGTH);
        }
      }
    }
    expect(count).toBeGreaterThan(3);
  });
});
