import { describe, expect, it } from 'vitest';
import { length, sub, vec2 } from './math/vec2';
import { step } from './match';
import { DRIBBLE_OFFSET, TOUCH_TICKS } from './rules/possession';
import { dribbleBall } from './rules/possession';
import { createMatch } from './match';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { stateHash } from './hash';
import { NO_INPUT, type MatchState, type PlayerInput } from './types';

const ME = 'home-P1';
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
const repeat = (s: MatchState, input: PlayerInput, n: number): MatchState => {
  for (let i = 0; i < n; i++) s = step(s, input);
  return s;
};
const playerOf = (s: MatchState, id: string) => s.players.find((p) => p.id === id)!;

/** Sân trống AI: chỉ người trong `at` đứng gần, còn lại dạt ra biên; `ME` đang giữ bóng. */
function scenario(at: Record<string, ReturnType<typeof vec2>>): MatchState {
  const s = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 7, difficulty: 'easy' });
  const players = s.players.map((p, i) => ({ ...p, pos: at[p.id] ?? vec2(-28, -18 + i * 2.7) }));
  const me = players.find((p) => p.id === ME)!;
  return {
    ...s,
    ai: null,
    phase: 'play',
    ballDead: false,
    restart: null,
    players,
    controlledId: { home: ME, away: '' },
    ballOwnerId: ME,
    ball: dribbleBall(me),
  };
}
const gap = (s: MatchState) => length(sub(s.ball.pos, playerOf(s, ME).pos));
/** Đang dẫn bóng chạy theo +x, không nước rút. */
const running = () =>
  repeat(
    scenario({ [ME]: vec2(-20, 0), 'away-P6': vec2(-17, 1.5) }),
    press({ move: vec2(1, 0) }),
    60,
  );

describe('F4 — đẩy / kéo bóng khi đổi hướng', () => {
  it('đổi hướng ngang: bóng rời chân sang hướng mới rồi người đuổi kịp, không đổi chủ', () => {
    let s = running();
    let max = 0;
    for (let i = 0; i < 100; i++) {
      s = step(s, press({ move: vec2(0, 1) }));
      if (i === 0) expect(s.dribbleTouch?.kind).toBe('push');
      expect(s.ballOwnerId).toBe(ME);
      max = Math.max(max, gap(s));
    }
    expect(max).toBeGreaterThan(DRIBBLE_OFFSET + 0.2);
    expect(s.dribbleTouch).toBeNull();
    expect(gap(s)).toBeCloseTo(DRIBBLE_OFFSET);
  });

  it('bấm ngược hướng: kéo bóng về sau, không tuột, rồi xoay người', () => {
    let s = running();
    const back = press({ move: vec2(-1, 0) });
    s = step(s, back);
    expect(s.dribbleTouch?.kind).toBe('pull');
    s = repeat(s, back, TOUCH_TICKS - 1);
    // Người còn đang trôi tới, bóng đã nằm phía sau.
    expect(playerOf(s, ME).facing.x).toBeGreaterThan(0);
    expect(s.ball.pos.x).toBeLessThan(playerOf(s, ME).pos.x);
    s = repeat(s, back, 60);
    expect(s.ballOwnerId).toBe(ME);
    expect(playerOf(s, ME).facing.x).toBeLessThan(0);
    expect(gap(s)).toBeCloseTo(DRIBBLE_OFFSET);
  });

  it('chuyền giữa nhịp chạm vẫn đá được', () => {
    let s = step(running(), press({ move: vec2(0, 1) }));
    s = step(s, press({ move: vec2(0, 1), pass: true }));
    s = step(s, press({ move: vec2(0, 1) }));
    expect(s.ballOwnerId).toBeNull();
    expect(s.dribbleTouch).toBeNull();
    expect(length(s.ball.vel)).toBeGreaterThan(3);
  });

  it('tất định: cùng input thì cùng mã băm', () => {
    const run = () =>
      repeat(step(running(), press({ move: vec2(0, 1) })), press({ move: vec2(-1, 0) }), 40);
    expect(stateHash(run())).toBe(stateHash(run()));
  });
});
