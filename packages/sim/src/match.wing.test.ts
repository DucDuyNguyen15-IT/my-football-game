import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { length, sub, vec2, ZERO } from './math/vec2';
import { HALF_LENGTH, isInPenaltyArea } from './pitch';
import { dribbleBall } from './rules/possession';
import { TICK_RATE } from './tick';
import { NO_INPUT, type MatchState } from './types';

/*
 * Dẫn bóng ở cánh 1/3 cuối: đồng đội phải vào vòng cấm (cột gần/xa) thay vì chạy theo bóng.
 * home-P5 (người chơi điều khiển) dẫn bóng, input đứng yên.
 */
const ME = 'home-P5';

function scene(side: 1 | -1): MatchState {
  const s = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 5, difficulty: 'easy' });
  // Đồng đội đang ở khoảng giữa sân (dời x +16 so với vị trí giao bóng), đối phương giữ nguyên.
  const players = s.players.map((p) =>
    p.id === ME
      ? { ...p, pos: vec2(HALF_LENGTH - 12, side * 16), vel: ZERO }
      : p.team === 'home' && p.position !== 'GK'
        ? { ...p, pos: vec2(p.pos.x + 16, p.pos.y) }
        : p,
  );
  return {
    ...s,
    phase: 'play',
    ballDead: false,
    restart: null,
    players,
    ballOwnerId: ME,
    ball: dribbleBall(players.find((p) => p.id === ME)!),
    lastTouchTeam: 'home',
    controlledId: { ...s.controlledId, home: ME },
  };
}

describe.each([1, -1] as const)('dẫn bóng cánh y=%i·16', (side) => {
  it('sau ~3 s: ≥2 đồng đội trong vòng cấm (có cột gần và cột xa), ≤1 quanh người dẫn bóng', () => {
    let s = scene(side);
    // Giữ bóng cho người chơi: đứng yên, chỉ xét tới khi chưa mất bóng.
    for (let i = 0; i < 3 * TICK_RATE && s.ballOwnerId === ME; i++) s = step(s, NO_INPUT);
    expect(s.ballOwnerId).toBe(ME);
    const mates = s.players.filter((p) => p.team === 'home' && p.id !== ME && p.position !== 'GK');
    const inBox = mates.filter((p) => isInPenaltyArea(p.pos, 1));
    const near = inBox.filter((p) => Math.sign(p.pos.y) === side);
    const far = inBox.filter((p) => Math.sign(p.pos.y) === -side);
    const me = s.players.find((p) => p.id === ME)!;
    const around = mates.filter((p) => length(sub(p.pos, me.pos)) <= 8);
    expect(inBox.length).toBeGreaterThanOrEqual(2);
    expect(near.length).toBeGreaterThanOrEqual(1);
    expect(far.length).toBeGreaterThanOrEqual(1);
    expect(around.length).toBeLessThanOrEqual(1);
  });
});
