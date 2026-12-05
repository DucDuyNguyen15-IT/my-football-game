import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { vec2, ZERO } from './math/vec2';
import { CENTER_CIRCLE_RADIUS, HALF_LENGTH, isInPenaltyArea } from './pitch';
import { isKeeperHandling } from './rules/fouls';
import { dribbleBall } from './rules/possession';
import { NO_INPUT, type MatchState, type PlayerInput } from './types';

const setup = { home: starterLikeTeam, away: cpuEasyTeam, seed: 7, difficulty: 'easy' as const };
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
const repeat = (s: MatchState, input: PlayerInput, n: number) => {
  let cur = s;
  for (let i = 0; i < n; i++) cur = step(cur, input);
  return cur;
};
const gkOf = (s: MatchState) => s.players.find((p) => p.id === 'home-GK')!;

/** Thủ môn nhà (người chơi điều khiển) ôm bóng trong vòng cấm, mọi người khác đứng xa, máy tắt. */
function keeperHolding(): MatchState {
  const s = createMatch(setup);
  const players = s.players.map((p, i) => ({
    ...p,
    pos: p.id === 'home-GK' ? vec2(-HALF_LENGTH + 5, 0) : vec2(5 + i, p.team === 'home' ? -15 : 15),
    vel: ZERO,
  }));
  const gk = players.find((p) => p.id === 'home-GK')!;
  return {
    ...s,
    ai: null,
    phase: 'play',
    ballDead: false,
    restart: null,
    players,
    controlledId: { home: 'home-GK', away: '' },
    ballOwnerId: 'home-GK',
    ownerSinceTick: s.tick,
    ball: dribbleBall(gk),
  };
}

describe('thủ môn ôm bóng bằng tay', () => {
  it('giữ mũi tên ra ngoài 3 s: vẫn trong vòng cấm, vẫn cầm bóng', () => {
    const s = repeat(keeperHolding(), press({ move: vec2(1, 0), sprint: true }), 3 * 60);
    expect(isInPenaltyArea(gkOf(s).pos, -1)).toBe(true);
    expect(isInPenaltyArea(s.ball.pos, -1)).toBe(true);
    expect(s.ballOwnerId).toBe('home-GK');
  });

  it('bấm W: bóng xuống chân, dẫn ra ngoài vòng cấm được, không cầm tay lại', () => {
    let s = step(keeperHolding(), NO_INPUT);
    s = step(s, press({ through: true, move: vec2(1, 0) }));
    expect(s.backPass).toBe('home');
    // Còn trong vòng cấm mà không còn tính là ôm tay.
    expect(isKeeperHandling(gkOf(s), s.half, s.backPass)).toBe(false);
    s = repeat(s, press({ move: vec2(1, 0), sprint: true }), 2 * 60);
    expect(isInPenaltyArea(gkOf(s).pos, -1)).toBe(false);
    expect(s.ballOwnerId).toBe('home-GK');
  });
});

describe('giao bóng: mọi người ở phần sân nhà', () => {
  it('người chơi giữ mũi tên về sân đối thủ 3 s: dừng ở vạch giữa sân, đối phương ngoài vòng tròn', () => {
    const s0 = createMatch(setup);
    expect(s0.phase).toBe('kickoff');
    const taker = s0.restart!.takerId;
    const other = s0.players.find((p) => p.team === 'home' && p.id !== taker && p.slot !== 'GK')!;
    const s = repeat(
      { ...s0, controlledId: { ...s0.controlledId, home: other.id } },
      press({ move: vec2(1, 0), sprint: true }),
      3 * 60,
    );
    expect(s.phase).toBe('kickoff');
    for (const p of s.players) {
      if (p.team === 'home') expect(p.pos.x).toBeLessThanOrEqual(1e-9);
      else {
        expect(p.pos.x).toBeGreaterThanOrEqual(-1e-9);
        expect(Math.hypot(p.pos.x, p.pos.y)).toBeGreaterThanOrEqual(CENTER_CIRCLE_RADIUS - 1e-6);
      }
    }
    expect(s.players.find((p) => p.id === other.id)!.pos.x).toBeGreaterThan(-1);
  });
});
