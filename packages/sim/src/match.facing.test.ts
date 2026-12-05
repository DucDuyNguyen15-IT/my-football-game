import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, cpuHardTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { dot, length, normalize, sub, vec2 } from './math/vec2';
import { NO_INPUT, type MatchState, type PlayerInput } from './types';

/*
 * Hướng mặt cầu thủ: người đá quay mặt về hướng bóng đi, thủ môn nhìn bóng, giao bóng của người
 * chơi không lộ hướng lúc chờ. Quét trận autopilot để bắt từng lần bóng rời chân.
 */

const SEEDS = [1, 2, 3, 4, 5, 6];
const auto = (seed: number) =>
  createMatch({
    home: starterLikeTeam,
    away: seed % 2 === 0 ? cpuHardTeam : cpuEasyTeam,
    seed,
    difficulty: seed % 2 === 0 ? 'hard' : 'easy',
    autopilot: true,
  });

interface Scan {
  restartDots: number[];
  liveDots: number[];
  gkDots: number[];
  passes: number;
  turnovers: number;
}

function scan(): Scan {
  const out: Scan = { restartDots: [], liveDots: [], gkDots: [], passes: 0, turnovers: 0 };
  for (const seed of SEEDS) {
    let s = auto(seed);
    for (let i = 0; i < 12_000 && s.phase !== 'full_time'; i++) {
      const prev = s;
      s = step(s, NO_INPUT);
      const v = s.ball.vel;
      const dir = length(v) > 0 ? normalize(v) : null;
      if (prev.ballDead && !s.ballDead && prev.restart && dir && prev.restart.type !== 'penalty') {
        const t = s.players.find((p) => p.id === prev.restart!.takerId)!;
        out.restartDots.push(dot(t.facing, dir));
      } else if (
        prev.ballOwnerId &&
        s.ballOwnerId === null &&
        !s.ballDead &&
        dir &&
        !s.windup &&
        s.kickLock?.playerId === prev.ballOwnerId &&
        length(v) > 5
      ) {
        const o = prev.players.find((p) => p.id === prev.ballOwnerId)!;
        if (o.position !== 'GK') {
          out.liveDots.push(dot(o.facing, dir));
          out.passes++;
        }
      }
      if (prev.ballOwnerId && s.ballOwnerId && prev.ballOwnerId !== s.ballOwnerId) {
        const a = s.players.find((p) => p.id === prev.ballOwnerId)!;
        const b = s.players.find((p) => p.id === s.ballOwnerId)!;
        if (a.team !== b.team) out.turnovers++;
      }
      // GK không cầm bóng, không bay người: nhìn về bóng.
      for (const g of s.players) {
        if (g.position !== 'GK' || s.ballOwnerId === g.id || s.phase !== 'play') continue;
        if (length(g.vel) > 3) continue;
        const d = sub(s.ball.pos, g.pos);
        if (length(d) > 3 && !s.windup && s.lastShot === null)
          out.gkDots.push(dot(g.facing, normalize(d)));
      }
    }
  }
  return out;
}

const pct = (a: number[], min: number) => a.filter((x) => x >= min).length / a.length;

describe('hướng mặt khi đá', () => {
  const r = scan();

  it('máy đá bóng chết: lúc bóng rời chân mặt quay về hướng bóng (>0.85)', () => {
    expect(r.restartDots.length).toBeGreaterThan(20);
    expect(pct(r.restartDots, 0.85)).toBeGreaterThan(0.9);
  });
  it('AI bóng sống: lúc đá mặt quay về hướng bóng (>0.7 so với bóng thật, đã gồm sai số chuyền; hướng ý định >= 0.85)', () => {
    expect(r.liveDots.length).toBeGreaterThan(100);
    expect(pct(r.liveDots, 0.7)).toBeGreaterThan(0.95);
  });
  it('thủ môn không cầm bóng nhìn về bóng (>0.7)', () => {
    expect(r.gkDots.length).toBeGreaterThan(500);
    expect(pct(r.gkDots, 0.7)).toBeGreaterThan(0.95);
  });
});

describe('giao bóng của người chơi', () => {
  const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
  const toKickoffWait = (): MatchState => {
    let s = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 3, difficulty: 'easy' });
    for (let i = 0; i < 600 && !(s.restart && s.tick >= s.restart.readyTick); i++)
      s = step(s, NO_INPUT);
    return s;
  };
  it('giữ mũi tên khi chờ không đổi hướng mặt; bấm S mới quay và chuyền', () => {
    let s = toKickoffWait();
    expect(s.restart?.type).toBe('kickoff');
    const id = s.restart!.takerId;
    expect(s.restart!.team).toBe('home');
    const f0 = s.players.find((p) => p.id === id)!.facing;
    for (let i = 0; i < 10; i++) s = step(s, press({ move: vec2(0, 1) }));
    expect(s.players.find((p) => p.id === id)!.facing).toEqual(f0);
    s = step(s, press({ move: vec2(0, 1), pass: true }));
    const after = s.players.find((p) => p.id === id)!.facing;
    expect(dot(after, vec2(0, 1))).toBeGreaterThan(0.99);
  });
});
