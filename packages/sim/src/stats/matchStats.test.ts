import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from '../fixtures/demoTeams';
import { goldenInput } from '../fixtures/golden';
import { createMatch, step } from '../match';
import { buildMatchSetup } from '../replay';
import { HALF_LENGTH } from '../pitch';
import { isOnTarget, trackStats } from './matchStats';
import type { MatchState } from '../types';

const fresh = (seed = 1) =>
  createMatch(
    buildMatchSetup({ seed, difficulty: 'easy', home: starterLikeTeam, away: cpuEasyTeam }),
  );
const withBall = (s: MatchState, pos: { x: number; y: number }, vel: { x: number; y: number }) => ({
  ...s,
  ball: { ...s.ball, pos, vel, z: 0, vz: 0 },
});

describe('isOnTarget', () => {
  it('đúng khi hướng vào khung, sai khi lệch cột hoặc bay ngược', () => {
    const s = fresh(); // hiệp 1: đội nhà tấn công +x
    expect(isOnTarget(withBall(s, { x: 20, y: 0 }, { x: 20, y: 1 }), 'home')).toBe(true);
    expect(isOnTarget(withBall(s, { x: 20, y: 0 }, { x: 20, y: 8 }), 'home')).toBe(false);
    expect(isOnTarget(withBall(s, { x: 20, y: 0 }, { x: -20, y: 0 }), 'home')).toBe(false);
    expect(isOnTarget(withBall(s, { x: -HALF_LENGTH + 10, y: 0 }, { x: -20, y: 0 }), 'away')).toBe(
      true,
    );
  });
});

describe('cú sút của thủ môn', () => {
  it('phát bóng / ném / goal kick không tính là cú sút', () => {
    let s = createMatch({
      ...buildMatchSetup({ seed: 5, difficulty: 'easy', home: starterLikeTeam, away: cpuEasyTeam }),
      autopilot: true,
    });
    let keeperKicks = 0;
    while (s.phase !== 'full_time') {
      const prev = s;
      s = step(s, goldenInput(s.tick));
      const kicker = s.players.find((p) => p.id === s.kickLock?.playerId);
      if (s.kickLock !== prev.kickLock && kicker?.position === 'GK') {
        keeperKicks += 1;
        expect(s.shots).toEqual(prev.shots);
      }
    }
    expect(keeperKicks).toBeGreaterThan(0);
  });
});

describe('trackStats', () => {
  it('ghi bàn + kiến tạo theo người chạm bóng gần nhất cùng đội', () => {
    const a = fresh();
    const mk = (id: string, tick: number, owner: string | null): MatchState => ({
      ...a,
      tick,
      ballOwnerId: owner,
      phase: 'play',
    });
    let st = a.stats;
    let prev = mk('x', 1, null);
    for (const [tick, owner] of [
      [2, 'home-P1'],
      [3, 'home-P2'],
    ] as const) {
      const next = mk('x', tick, owner);
      st = trackStats({ ...prev, stats: st }, next);
      prev = next;
    }
    const goal: MatchState = { ...mk('x', 4, null), score: { home: 1, away: 0 } };
    st = trackStats({ ...prev, stats: st }, goal);
    expect(st.goals).toMatchObject([
      { team: 'home', scorerId: 'home-P2', assistId: 'home-P1', ownGoal: false, tick: 4 },
    ]);
    expect(st.possessionTicks).toEqual({ home: 2, away: 0 });
    expect(st.lastTouch).toBeNull();
  });

  it('cả trận: số bàn trong stats khớp tỉ số, kiểm soát bóng cộng đủ', () => {
    let s = fresh(3);
    for (let i = 0; s.phase !== 'full_time'; i++) s = step(s, goldenInput(i));
    const own = (t: 'home' | 'away') => s.stats.goals.filter((g) => g.team === t).length;
    expect(own('home')).toBe(s.score.home);
    expect(own('away')).toBe(s.score.away);
    expect(s.stats.possessionTicks.home + s.stats.possessionTicks.away).toBeGreaterThan(0);
    for (const t of ['home', 'away'] as const) {
      expect(s.stats.shotsOnTarget[t]).toBeLessThanOrEqual(s.shots[t]);
    }
  });
});
