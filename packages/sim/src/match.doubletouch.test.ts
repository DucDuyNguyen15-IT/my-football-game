import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, cpuHardTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { vec2, ZERO } from './math/vec2';
import { NO_INPUT, type MatchState } from './types';

/*
 * Luật chạm hai lần: người thực hiện tình huống cố định chạm bóng lại trước người khác → đá phạt
 * cho đội kia tại chỗ chạm; người khác chạm trước thì hợp lệ; AI không tự gây lỗi.
 */

const setup = { home: starterLikeTeam, away: cpuEasyTeam, seed: 7, difficulty: 'easy' as const };

/** Người chơi giao bóng xong (bóng đã rời chân), rồi dựng bóng nằm yên ngay chân `takerId`. */
function afterKick(): { s: MatchState; takerId: string } {
  const start = createMatch(setup);
  const takerId = start.restart!.takerId;
  const kicked = step(start, { ...NO_INPUT, pass: true });
  expect(kicked.restartToucher).toBe(takerId);
  const taker = kicked.players.find((p) => p.id === takerId)!;
  const players = kicked.players.map((p, i) =>
    p.id === takerId ? p : { ...p, pos: vec2(-40 + i, p.team === 'home' ? 25 : -25), vel: ZERO },
  );
  const s: MatchState = {
    ...kicked,
    players,
    kickLock: null,
    passReceiver: kicked.passReceiver,
    ball: { pos: taker.pos, vel: ZERO, z: 0, vz: 0 },
  };
  return { s, takerId };
}

/** Chạy hết quãng dừng sau bàn thắng / phạm lỗi tới lúc tình huống đã xếp. */
const settle = (s: MatchState): MatchState => {
  let cur = s;
  while (cur.deadPause) cur = step(cur, NO_INPUT);
  return cur;
};

describe('chạm hai lần', () => {
  it('người thực hiện chạm bóng lại trước người khác → đá phạt cho đội kia tại chỗ chạm', () => {
    const { s } = afterKick();
    const n = settle(step(s, NO_INPUT));
    expect(n.ballDead).toBe(true);
    expect(n.restart).toMatchObject({ type: 'free_kick', team: 'away', doubleTouch: true });
    expect(Math.abs(n.restart!.spot.x - s.ball.pos.x)).toBeLessThan(1.5);
    expect(n.restartToucher).toBeNull();
  });

  it('người khác chạm trước thì người thực hiện chạm sau là hợp lệ', () => {
    const { s, takerId } = afterKick();
    const other = s.players.find(
      (p) => p.team === 'home' && p.id !== takerId && p.position !== 'GK',
    )!;
    const moved = {
      ...s,
      players: s.players.map((p) => (p.id === other.id ? { ...p, pos: s.ball.pos } : p)),
    };
    const a = step(moved, NO_INPUT);
    expect(a.ballOwnerId).toBe(other.id);
    expect(a.restartToucher).toBeNull();
    // Bóng lại nằm yên dưới chân người thực hiện.
    const taker = a.players.find((p) => p.id === takerId)!;
    const b = step(
      {
        ...a,
        ballOwnerId: null,
        kickLock: null,
        players: a.players.map((p) => (p.id === other.id ? { ...p, pos: vec2(-40, 25) } : p)),
        ball: { pos: taker.pos, vel: ZERO, z: 0, vz: 0 },
      },
      NO_INPUT,
    );
    expect(b.ballOwnerId).toBe(takerId);
    expect(b.ballDead).toBe(false);
  });

  it('quét 24 trận autopilot: không có lỗi chạm hai lần', () => {
    let faults = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let s = createMatch({
        home: starterLikeTeam,
        away: seed % 2 === 0 ? cpuHardTeam : cpuEasyTeam,
        seed,
        difficulty: seed % 2 === 0 ? 'hard' : 'easy',
        autopilot: true,
      });
      for (let i = 0; i < 12_000 && s.phase !== 'full_time'; i++) {
        s = step(s, NO_INPUT);
        if (s.restart?.doubleTouch) faults++;
      }
    }
    expect(faults).toBe(0);
  }, 300_000);
});
