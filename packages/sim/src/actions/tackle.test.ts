import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from '../fixtures/demoTeams';
import { createMatch } from '../match';
import { vec2, ZERO, type Vec2 } from '../math/vec2';
import { seedRng } from '../rng';
import { dribbleBall } from '../rules/possession';
import { standTackleReachFor, standTackleWinChance, tackleReachFor } from '../stats/params';
import type { PlayerState } from '../types';
import { resolveStandTackle, resolveTackle } from './tackle';

/*
 * Tắc bóng đứng (giữ D khi không có bóng, task 5.15) so với xoạc (task 5.6).
 * home-P1 đứng trước mặt away-P4 đang dẫn bóng về −x, bóng nằm giữa hai người.
 */

const base = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 1, difficulty: 'easy' });
const pick = (id: string) => base.players.find((p) => p.id === id)!;

function duel(opts: { me?: Vec2; defending?: number; ownerFacing?: Vec2 } = {}) {
  const owner: PlayerState = {
    ...pick('away-P4'),
    pos: vec2(0, 0),
    vel: ZERO,
    facing: opts.ownerFacing ?? vec2(-1, 0),
  };
  const meBase = pick('home-P1');
  const me: PlayerState = {
    ...meBase,
    pos: opts.me ?? vec2(-1.2, 0),
    vel: ZERO,
    facing: vec2(1, 0),
    stats: { ...meBase.stats, defending: opts.defending ?? meBase.stats.defending },
  };
  return { me, owner, players: [me, owner], ball: dribbleBall(owner) };
}

describe('tham số tắc bóng đứng', () => {
  it('tầm tắc đứng ngắn hơn tầm xoạc ở mọi mức Phòng ngự', () => {
    for (const def of [1, 50, 99]) {
      expect(standTackleReachFor(def)).toBeLessThan(tackleReachFor(def));
    }
  });

  it('tỉ lệ giành bóng tăng theo Phòng ngự, giảm theo Rê bóng', () => {
    expect(standTackleWinChance(90, 60)).toBeGreaterThan(standTackleWinChance(50, 60));
    expect(standTackleWinChance(70, 90)).toBeLessThan(standTackleWinChance(70, 40));
  });
});

const AHEAD = vec2(1, 0);

describe('resolveStandTackle (F1: kết quả theo hình học tại tick ra chân)', () => {
  it('không có người dẫn bóng đối phương → miss, không tung xác suất', () => {
    const d = duel();
    const mate = { ...d.owner, team: 'home' as const };
    const rng = seedRng(5);
    expect(resolveStandTackle([d.me, mate], d.me, AHEAD, d.ball, mate.id, rng)).toEqual({
      outcome: { type: 'miss' },
      rng,
    });
    expect(resolveStandTackle(d.players, d.me, AHEAD, d.ball, null, rng).outcome).toEqual({
      type: 'miss',
    });
  });

  it('chân hướng đi chỗ khác, xa người và bóng → hụt (failed), không tung xác suất', () => {
    const d = duel();
    const rng = seedRng(5);
    const r = resolveStandTackle(d.players, d.me, vec2(-1, 0), d.ball, d.owner.id, rng);
    expect(r.outcome).toEqual({ type: 'failed' });
    expect(r.rng).toBe(rng);
  });

  it('từ phía sau mà chân không chạm gì (xa hơn hitbox) → hụt, không phạm lỗi', () => {
    // Người dẫn bóng quay mặt +x, người tắc đứng sau lưng cách 2 m, chân dài chưa tới.
    const d = duel({ me: vec2(-2, 0), ownerFacing: vec2(1, 0), defending: 1 });
    const ball = { ...d.ball, pos: vec2(0.6, 0) };
    expect(
      resolveStandTackle(d.players, d.me, AHEAD, ball, d.owner.id, seedRng(5)).outcome,
    ).toEqual({
      type: 'failed',
    });
  });

  it('chạm người mà không chạm bóng từ phía sau → phạm lỗi fromBehind, không tung xác suất', () => {
    const d = duel({ me: vec2(-0.9, 0), ownerFacing: vec2(1, 0) });
    const ball = { ...d.ball, pos: vec2(2, 0) };
    const rng = seedRng(5);
    const r = resolveStandTackle(d.players, d.me, AHEAD, ball, d.owner.id, rng);
    expect(r.outcome).toEqual({
      type: 'foul',
      victimId: d.owner.id,
      fromBehind: true,
      rough: false,
    });
    expect(r.rng).toBe(rng);
  });

  it('chạm người không chạm bóng từ phía trước → phạm lỗi, không phải fromBehind', () => {
    // Bóng lệch sang bên (y = 1.5), chân quét thẳng vào thân người dẫn bóng.
    const d = duel();
    const ball = { ...d.ball, pos: vec2(-0.6, 1.5) };
    const r = resolveStandTackle(d.players, d.me, AHEAD, ball, d.owner.id, seedRng(5));
    expect(r.outcome).toEqual({
      type: 'foul',
      victimId: d.owner.id,
      fromBehind: false,
      rough: false,
    });
  });

  it('chạm bóng thì tung giành bóng: Phòng ngự 90 thắng nhiều hơn Phòng ngự 50 (1.000 lần)', () => {
    const wins = (defending: number) => {
      const d = duel({ defending });
      let n = 0;
      for (let seed = 1; seed <= 1000; seed++) {
        const r = resolveStandTackle(d.players, d.me, AHEAD, d.ball, d.owner.id, seedRng(seed));
        if (r.outcome.type === 'won') n++;
      }
      return n;
    };
    const strong = wins(90);
    expect(strong).toBeGreaterThan(wins(50));
    expect(strong / 1000).toBeCloseTo(standTackleWinChance(90, duel().owner.stats.dribbling), 1);
  });

  it('chạm bóng nhưng thua tung: phạm lỗi nếu chân cũng chạm người, không thì failed', () => {
    const d = duel();
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      outcomes.add(
        resolveStandTackle(d.players, d.me, AHEAD, d.ball, d.owner.id, seedRng(seed)).outcome.type,
      );
    }
    expect(outcomes.has('won')).toBe(true);
    expect(outcomes.has('failed') || outcomes.has('foul')).toBe(true);
  });
});
