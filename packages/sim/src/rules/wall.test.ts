import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from '../fixtures/demoTeams';
import { createMatch, step } from '../match';
import { dot, length, normalize, scale, sub, vec2, ZERO } from '../math/vec2';
import { HALF_LENGTH } from '../pitch';
import { NO_INPUT, type MatchState } from '../types';
import { setupRestart } from './restarts';
import { WALL_DISTANCE } from './wall';

const base = () =>
  createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 3, difficulty: 'easy' });
/** Đá phạt của đội nhà (hiệp 1 tấn công +x) tại `spot`. */
const setup = (spot: ReturnType<typeof vec2>) =>
  setupRestart(base().players, { type: 'free_kick', team: 'home', spot }, 1, 0);

describe('hàng rào đá phạt', () => {
  it('22 m chính diện: 3 người cách bóng 9,15 m, trên đường bóng → khung, sát nhau, mặt về bóng', () => {
    const spot = vec2(HALF_LENGTH - 22, 0);
    const { players, restart } = setup(spot);
    const wall = players.filter(
      (p) => p.team === 'away' && p.position !== 'GK' && restart.wall?.[p.id],
    );
    expect(wall).toHaveLength(3);
    const toGoal = normalize(sub(vec2(HALF_LENGTH, 0), spot));
    for (const p of wall) {
      expect(Math.abs(length(sub(p.pos, spot)) - WALL_DISTANCE)).toBeLessThan(0.3);
      expect(dot(normalize(sub(p.pos, spot)), toGoal)).toBeGreaterThan(0.99);
      expect(dot(p.facing, normalize(sub(spot, p.pos)))).toBeGreaterThan(0.99);
    }
    const ys = wall.map((p) => p.pos.y).sort((a, b) => a - b);
    expect(ys[1]! - ys[0]!).toBeLessThan(0.7);
    expect(ys[2]! - ys[1]!).toBeLessThan(0.7);
  });

  it('số người theo khoảng cách: 4 / 3 / 2, xa 40 m thì không xếp', () => {
    const n = (d: number) =>
      Object.keys(setup(vec2(HALF_LENGTH - d, 0)).restart.wall ?? {}).length - 1;
    expect([n(18), n(23), n(28)]).toEqual([4, 3, 2]);
    expect(setup(vec2(-10, 0)).restart.wall).toBeUndefined();
  });

  it('thủ môn lệch phía không có hàng rào; hàng rào đứng yên tới khi đá rồi AI chạy bình thường', () => {
    const spot = vec2(HALF_LENGTH - 22, 4);
    const { players, restart } = setup(spot);
    const gk = players.find((p) => p.id === 'away-GK')!;
    expect(Math.sign(gk.pos.y)).toBe(-1);
    let s: MatchState = {
      ...base(),
      players,
      humans: [],
      phase: 'dead_ball',
      ballDead: true,
      ballOwnerId: null,
      restart,
      ball: { pos: spot, vel: ZERO, z: 0, vz: 0 },
    };
    const ids = Object.keys(restart.wall!).filter((id) => id !== 'away-GK');
    for (let i = 0; i < 60 && s.restart; i++) {
      s = step(s, NO_INPUT);
      for (const id of ids) {
        const p = s.players.find((q) => q.id === id)!;
        expect(length(sub(p.pos, restart.wall![id]!.pos))).toBeLessThan(1e-9);
      }
    }
    for (let i = 0; i < 400 && s.restart; i++) s = step(s, NO_INPUT);
    expect(s.restart).toBeNull();
    for (let i = 0; i < 60; i++) s = step(s, NO_INPUT);
    const moved = ids.filter(
      (id) => length(sub(s.players.find((q) => q.id === id)!.pos, restart.wall![id]!.pos)) > 0.5,
    );
    expect(moved.length).toBeGreaterThan(0);
  });

  it('bóng sút thấp vào hàng rào bị chặn, bóng vọt qua đầu thì đi tiếp', () => {
    const spot = vec2(HALF_LENGTH - 22, 0);
    const { players, restart } = setup(spot);
    const wallIds = Object.keys(restart.wall!).filter((id) => id !== 'away-GK');
    const target = players.find((p) => p.id === wallIds[0])!;
    const dir = normalize(sub(target.pos, spot));
    const run = (z: number) => {
      let s: MatchState = {
        ...base(),
        players,
        humans: [],
        phase: 'play',
        ballDead: false,
        ballOwnerId: null,
        restart: null,
        kickLock: { playerId: 'home-P1', untilTick: 1e9 },
        ball: { pos: spot, vel: scale(dir, 30), z, vz: z > 1 ? 3 : 0 },
      };
      for (let i = 0; i < 40; i++) s = step(s, NO_INPUT);
      return s;
    };
    const low = run(0.1);
    // Người rào khống chế hoặc làm bóng bật ra: dù cách nào cũng là người chạm cuối.
    expect(low.lastTouchTeam).toBe('away');
    const high = run(2.2);
    expect(high.lastTouchTeam).toBe('home');
    expect(dot(sub(high.ball.pos, target.pos), dir)).toBeGreaterThan(0);
  });
});
