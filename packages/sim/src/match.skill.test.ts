import { describe, expect, it } from 'vitest';
import {
  aiSkillMove,
  SKILL_COOLDOWN_TICKS,
  SKILLS,
  skillFailChance,
  skillKindFor,
} from './actions/skill';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { stateHash } from './hash';
import { dot, length, sub, vec2, type Vec2 } from './math/vec2';
import { createMatch, step } from './match';
import { dribbleBall } from './rules/possession';
import { NO_INPUT, type MatchState, type PlayerInput, type SkillKind } from './types';

const ME = 'home-P1';
const FOE = 'away-P6';
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
const playerOf = (s: MatchState, id: string) => s.players.find((p) => p.id === id)!;
const RIGHT = vec2(1, 0);
/** Hướng bấm của từng động tác khi đang chạy theo +x. */
const MOVE: Record<SkillKind, Vec2> = { stepover: RIGHT, hook: vec2(0, 1), roulette: vec2(-1, 0) };

/** `ME` dẫn bóng chạy theo +x; người khác dạt ra biên trừ `foe`. */
function running(stars: number | undefined, foe?: Vec2, seed = 7): MatchState {
  const s0 = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed, difficulty: 'easy' });
  const players = s0.players.map((p, i) => ({
    ...p,
    pos: p.id === ME ? vec2(-20, 0) : vec2(-28, -18 + i * 2.7),
    ...(p.id === ME && stars !== undefined ? { skillMoves: stars } : {}),
  }));
  let s: MatchState = {
    ...s0,
    ai: null,
    phase: 'play',
    ballDead: false,
    restart: null,
    players,
    controlledId: { home: ME, away: '' },
    ballOwnerId: ME,
    ball: dribbleBall(players.find((p) => p.id === ME)!),
  };
  for (let i = 0; i < 60; i++) s = step(s, press({ move: RIGHT }));
  if (foe) {
    const me = playerOf(s, ME).pos;
    const pos = vec2(me.x + foe.x, me.y + foe.y);
    s = { ...s, players: s.players.map((p) => (p.id === FOE ? { ...p, pos } : p)) };
  }
  return s;
}
/** Bấm Shift + hướng, bỏ yếu tố hỏng (trừ khi `fail`). */
function start(s: MatchState, kind: SkillKind, fail = false): MatchState {
  const out = step(s, press({ move: MOVE[kind], adjust: true }));
  return out.skill ? { ...out, skill: { ...out.skill, fail } } : out;
}

describe('F21 — động tác kỹ thuật', () => {
  it('hướng bấm chọn động tác', () => {
    expect(skillKindFor(RIGHT, vec2(0, 0))).toBe('stepover');
    for (const k of ['stepover', 'hook', 'roulette'] as const) {
      expect(skillKindFor(RIGHT, MOVE[k])).toBe(k);
    }
  });

  it('thiếu sao: không có động tác, không mất bóng, không tiêu rng; đủ sao thì làm được', () => {
    for (const kind of ['stepover', 'hook', 'roulette'] as const) {
      const min = SKILLS[kind].stars;
      for (const stars of [undefined, min - 1]) {
        const s = running(stars);
        const out = step(s, press({ move: MOVE[kind], adjust: true }));
        expect(out.skill).toBeNull();
        expect(out.ballOwnerId).toBe(ME);
        expect(out.rng).toBe(s.rng);
      }
      expect(step(running(min), press({ move: MOVE[kind], adjust: true })).skill?.kind).toBe(kind);
    }
  });

  it('làm xong vẫn giữ bóng, chạy ra đúng hướng và bóng không nhảy; chưa hết chờ thì không làm lại', () => {
    for (const kind of ['stepover', 'hook', 'roulette'] as const) {
      let s = start(running(5), kind);
      const { dir, ticks } = s.skill!;
      // Giữ nguyên phím như người chơi thật, kể cả nước rút.
      const input = press({ move: MOVE[kind], adjust: true, sprint: true });
      for (let i = 0; i < ticks; i++) {
        const before = s.ball.pos;
        s = step(s, input);
        expect(s.ballOwnerId).toBe(ME);
        expect(length(sub(s.ball.pos, before))).toBeLessThan(0.35);
      }
      expect(s.skill).toBeNull();
      if (kind !== 'roulette') expect(dot(playerOf(s, ME).facing, dir)).toBeGreaterThan(0.95);
      s = step(s, press({ move: dir }));
      expect(step(s, press({ move: dir, adjust: true })).skill).toBeNull();
      expect(s.skillCooldown[ME]! - s.tick).toBeGreaterThan(SKILL_COOLDOWN_TICKS / 2);
    }
  });

  it('dư sao: nhanh hơn và ít hỏng hơn', () => {
    const at = (stars: number) => start(running(stars), 'stepover').skill!.ticks;
    expect(at(5)).toBeLessThan(at(3));
    expect(at(3)).toBeLessThan(at(2));
    const p = playerOf(running(2), ME);
    expect(skillFailChance({ ...p, skillMoves: 4 }, 'stepover')).toBeLessThan(
      skillFailChance(p, 'stepover'),
    );
  });

  it('hỏng: bóng văng về phía trước thành bóng tự do', () => {
    let s = start(running(5), 'hook', true);
    for (let i = 0; i < 60 && s.ballOwnerId; i++) s = step(s, press({ move: MOVE.hook }));
    expect(s.ballOwnerId).toBeNull();
    expect(s.skill).toBeNull();
    expect(dot(s.ball.vel, MOVE.hook)).toBeGreaterThan(2);
  });

  it('tắc đứng giữa nhịp che bóng thì hụt; tắc lúc mới bắt đầu hoặc chắn đúng hướng ra thì không bị né', () => {
    /** Cho đối thủ ra chân để kết quả tính đúng `at` (0..1) của động tác. */
    const tackleAt = (at: number, foe: Vec2, seed: number) => {
      let s = start(running(5, foe, seed), 'roulette');
      const hit = Math.round(s.skill!.ticks * at);
      for (let i = 0; i < hit; i++) s = step(s, press({ move: RIGHT }));
      const me = playerOf(s, ME).pos;
      const pos = vec2(me.x + foe.x, me.y + foe.y);
      s = {
        ...s,
        players: s.players.map((p) => (p.id === FOE ? { ...p, pos, vel: vec2(0, 0) } : p)),
        standTackle: { [FOE]: { startTick: -1000, dir: vec2(-foe.x, -foe.y) } },
      };
      // `standTackle` quá hạn bị lọc: đặt đúng tick ra chân.
      for (let w = 1; w < 60; w++) {
        const t = { ...s, standTackle: { [FOE]: { startTick: s.tick + 1 - w, dir: vec2(-1, 0) } } };
        const out = step(t, press({ move: RIGHT }));
        if (!out.standTackle[FOE]) return out;
      }
      throw new Error('không ra chân');
    };
    const side = vec2(0.75, 0.75);
    for (let seed = 1; seed <= 12; seed++) {
      const out = tackleAt(0.5, side, seed);
      expect(out.phase).toBe('play');
      expect(out.ballOwnerId).toBe(ME);
      expect(out.standTackleCooldown[FOE]).toBeDefined();
    }
    const lost = (at: number, foe: Vec2) =>
      Array.from({ length: 12 }, (_, i) => tackleAt(at, foe, i + 1)).filter(
        (o) => o.ballOwnerId !== ME || o.phase !== 'play',
      ).length;
    expect(lost(0.5, vec2(0.95, 0))).toBeGreaterThan(0);
    expect(lost(0.02, vec2(0.95, 0))).toBeGreaterThan(0);
  });

  it('máy chỉ làm khi đủ sao và bị chặn trước mặt, cố định theo lượt cầm bóng', () => {
    const s = running(5, vec2(2, 0));
    const me = playerOf(s, ME);
    const picks = (p: typeof me, players = s.players) =>
      Array.from({ length: 200 }, (_, i) => aiSkillMove(p, 1, players, i)).filter(Boolean).length;
    expect(picks(me)).toBeGreaterThan(40);
    expect(picks({ ...me, skillMoves: 2 })).toBeLessThan(picks(me));
    expect(picks({ ...me, skillMoves: 1 })).toBe(0);
    expect(picks(me, [me])).toBe(0);
    expect(aiSkillMove(me, 1, s.players, 9)).toEqual(aiSkillMove(me, 1, s.players, 9));
  });

  it('tất định: cùng input ra cùng mã băm', () => {
    const run = () => {
      let s = running(5, vec2(2, 0.4));
      for (let i = 0; i < 300; i++) {
        s = step(s, press({ move: RIGHT, adjust: i % 100 < 5, sprint: i > 50 }));
      }
      return stateHash(s);
    };
    expect(run()).toBe(run());
  });
});
