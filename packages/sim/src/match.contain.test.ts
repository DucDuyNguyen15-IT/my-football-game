import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { add, length, sub, vec2, ZERO, type Vec2 } from './math/vec2';
import { nextFloat, seedRng, type RngState } from './rng';
import { isFromBehind } from './actions/tackle';
import { dribbleBall } from './rules/possession';
import {
  CONTAIN_DIST,
  STAND_TACKLE_COOLDOWN_TICKS,
  STAND_TACKLE_WINDUP_TICKS,
  standTackleReachFor,
  standTackleWinChance,
} from './stats/params';
import { TICK_RATE } from './tick';
import { NO_INPUT, type MatchState, type PlayerInput } from './types';

/*
 * Giữ D khi không có bóng: áp sát + tắc bóng đứng (task 5.15). Người chơi cầm home-P1 (khung thành
 * nhà ở −x, hiệp 1), away-P4 dẫn bóng. Tắt AI để chỉ hai người này di chuyển.
 */

const setup = { home: starterLikeTeam, away: cpuEasyTeam, seed: 3, difficulty: 'easy' as const };
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...over });
const D = press({ shoot: true });
const repeat = (s: MatchState, input: PlayerInput, n: number): MatchState => {
  let cur = s;
  for (let i = 0; i < n; i++) cur = step(cur, input);
  return cur;
};
/** Chạy hết quãng dừng sau bàn thắng / phạm lỗi tới lúc tình huống đã xếp. */
const settle = (s: MatchState): MatchState => {
  let cur = s;
  while (cur.deadPause) cur = step(cur, NO_INPUT);
  return cur;
};
const ME = 'home-P1';
const OWNER = 'away-P4';
const playerOf = (s: MatchState, id: string) => s.players.find((p) => p.id === id)!;
const gap = (s: MatchState) => length(sub(playerOf(s, ME).pos, playerOf(s, OWNER).pos));

function scene(owner: Vec2, me: Vec2, ownerFacing: Vec2 = vec2(-1, 0), rng?: RngState): MatchState {
  const s = createMatch(setup);
  const players = s.players.map((p, i) => {
    const far = { ...p, pos: vec2(-12 + (i % 7) * 4, i < 7 ? -18 : 18), vel: ZERO };
    if (p.id === OWNER) return { ...far, pos: owner, facing: ownerFacing };
    if (p.id === ME) return { ...far, pos: me, facing: vec2(1, 0) };
    return far;
  });
  return {
    ...s,
    phase: 'play',
    ballDead: false,
    restart: null,
    players,
    ballOwnerId: OWNER,
    ball: dribbleBall(players.find((p) => p.id === OWNER)!),
    lastTouchTeam: 'away',
    controlledId: { home: ME, away: '' },
    rng: rng ?? s.rng,
    ai: null,
  };
}

const s0 = createMatch(setup);
const chance = standTackleWinChance(
  playerOf(s0, ME).stats.defending,
  playerOf(s0, OWNER).stats.dribbling,
);
/** Seed đầu tiên có hai lần tung kế tiếp thoả `pred`. */
function rngWhere(pred: (r1: number, r2: number) => boolean): RngState {
  for (let seed = 1; seed < 10_000; seed++) {
    const [r1, next] = nextFloat(seedRng(seed));
    if (pred(r1, nextFloat(next)[0])) return seedRng(seed);
  }
  throw new Error('không tìm được seed');
}
const winRoll = rngWhere((r1) => r1 < chance);
const loseRoll = rngWhere((r1) => r1 >= chance);

describe('giữ D: áp sát', () => {
  // Người dẫn bóng quay lưng (bóng ở phía +x) nên bóng không vào tầm tắc — chỉ kiểm việc áp sát.
  const away = vec2(1, 0);

  it('khoảng cách tới người dẫn bóng giảm rồi dừng quanh khoảng kèm, đứng phía khung thành nhà', () => {
    const start = scene(vec2(5, 3), vec2(-5, 3), away);
    const g0 = gap(start);
    const s1 = repeat(start, D, TICK_RATE);
    const s3 = repeat(s1, D, 2 * TICK_RATE);
    expect(gap(s1)).toBeLessThan(g0);
    expect(gap(s3)).toBeGreaterThan(CONTAIN_DIST - 0.4);
    expect(gap(s3)).toBeLessThan(CONTAIN_DIST + 0.4);
    expect(playerOf(s3, ME).pos.x).toBeLessThan(playerOf(s3, OWNER).pos.x);
    expect(length(playerOf(s3, ME).vel)).toBeLessThan(0.5);
    expect(s3.ballOwnerId).toBe(OWNER);
  });

  it('chạy vòng từ bên cạnh về chắn giữa người dẫn bóng và khung thành nhà', () => {
    const s = repeat(scene(vec2(0, 0), vec2(0, 8), away), D, 3 * TICK_RATE);
    expect(playerOf(s, ME).pos.x).toBeLessThan(-CONTAIN_DIST + 0.5);
    expect(Math.abs(playerOf(s, ME).pos.y)).toBeLessThan(0.6);
  });

  it('hướng bấm vẫn chỉnh được vị trí', () => {
    const start = scene(vec2(5, 0), vec2(-5, 0), away);
    const plain = repeat(start, D, TICK_RATE);
    const steered = repeat(start, press({ shoot: true, move: vec2(0, 1) }), TICK_RATE);
    expect(playerOf(steered, ME).pos.y).toBeGreaterThan(playerOf(plain, ME).pos.y + 0.5);
  });

  it('không giữ D thì không tự chạy', () => {
    const start = scene(vec2(5, 0), vec2(-5, 0), away);
    const s = repeat(start, NO_INPUT, TICK_RATE);
    expect(playerOf(s, ME).pos).toEqual(playerOf(start, ME).pos);
  });
});

/** Số tick từ lúc bấm D (tick 1) tới khi `done` đúng lần đầu (tối đa `max`). */
function ticksUntil(s: MatchState, input: PlayerInput, done: (s: MatchState) => boolean, max = 60) {
  let cur = s;
  for (let i = 1; i <= max; i++) {
    cur = step(cur, input);
    if (done(cur)) return { n: i, state: cur };
  }
  return { n: -1, state: cur };
}

describe('giữ D: tắc bóng đứng có pha ra chân (F1)', () => {
  const front = (rng: RngState) =>
    scene(vec2(0, 5), vec2(-CONTAIN_DIST + 0.4, 5), vec2(-1, 0), rng);

  it('bấm D chỉ bắt đầu ra chân: chưa đổi chủ, chưa tung xác suất; kết quả đúng sau WINDUP tick', () => {
    const before = front(winRoll);
    const first = step(before, D);
    expect(first.standTackle[ME]).toBeDefined();
    expect(first.ballOwnerId).toBe(OWNER);
    expect(first.rng).toBe(before.rng);
    const r = ticksUntil(before, D, (x) => x.ballOwnerId !== OWNER);
    expect(r.n).toBe(STAND_TACKLE_WINDUP_TICKS + 1);
    expect(r.state.ballOwnerId).toBe(ME);
    expect(r.state.kickLock?.playerId).toBe(OWNER);
    expect(r.state.standTackle[ME]).toBeUndefined();
  });

  it('trong pha ra chân người tắc bước theo hướng tắc và quay mặt theo hướng đó', () => {
    const before = front(winRoll);
    const mid = repeat(before, D, 6);
    expect(playerOf(mid, ME).pos.x).toBeGreaterThan(playerOf(before, ME).pos.x);
    expect(playerOf(mid, ME).facing.x).toBeGreaterThan(0.9);
  });

  it('giành bóng; giữ tiếp D rồi thả không thành sút', () => {
    const won = ticksUntil(front(winRoll), D, (x) => x.ballOwnerId === ME).state;
    const held = repeat(won, D, 30);
    expect(held.shotChargeTicks.home).toBe(0);
    const released = step(held, NO_INPUT);
    expect(released.ballOwnerId).toBe(ME);
    expect(released.phase).toBe('play');
  });

  it('chân chạm bóng nhưng thua tung và thân chạm người: phạm lỗi đúng tick ra chân, đội khách đá phạt, không thẻ', () => {
    const before = front(loseRoll);
    const r = ticksUntil(before, D, (x) => x.deadPause !== null);
    expect(r.n).toBe(STAND_TACKLE_WINDUP_TICKS + 1);
    const s = settle(r.state);
    expect(s.phase).toBe('dead_ball');
    expect(s.restart).toMatchObject({ type: 'free_kick', team: 'away' });
    expect(s.bookings).toEqual([]);
  });

  it('người dẫn bóng thoát khỏi chân giữa chừng → hụt: giữ bóng, không phạm lỗi, phải chờ hồi mới tắc lại', () => {
    const started = step(front(loseRoll), D);
    const away = vec2(6, 0);
    const moved: MatchState = {
      ...started,
      players: started.players.map((p) => (p.id === OWNER ? { ...p, pos: add(p.pos, away) } : p)),
    };
    const done = ticksUntil(moved, D, (x) => x.standTackle[ME] === undefined);
    expect(done.state.phase).toBe('play');
    expect(done.state.deadPause).toBeNull();
    expect(done.state.ballOwnerId).toBe(OWNER);
    expect(done.state.standTackleCooldown[ME]).toBe(done.state.tick + STAND_TACKLE_COOLDOWN_TICKS);
  });

  it('hụt kể cả từ phía sau: người dẫn bóng quay lưng và đã chạy xa, không phạm lỗi', () => {
    const reach = standTackleReachFor(playerOf(createMatch(setup), ME).stats.defending);
    // Người tắc đứng sau lưng, bóng (phía trước người dẫn) vừa trong tầm lúc bấm.
    const start = scene(vec2(0, 5), vec2(0.6 - reach + 0.02, 5), vec2(1, 0), loseRoll);
    expect(isFromBehind(playerOf(start, ME), playerOf(start, OWNER))).toBe(true);
    const started = step(start, D);
    expect(started.standTackle[ME]).toBeDefined();
    const moved: MatchState = {
      ...started,
      players: started.players.map((p) =>
        p.id === OWNER ? { ...p, pos: add(p.pos, vec2(8, 0)) } : p,
      ),
    };
    const done = ticksUntil(moved, D, (x) => x.standTackle[ME] === undefined);
    expect(done.state.deadPause).toBeNull();
    expect(done.state.ballOwnerId).toBe(OWNER);
  });

  it('người tắc đứng yên cạnh người dẫn bóng (không bấm D) không bao giờ gây phạm lỗi', () => {
    const start = scene(vec2(0, 5), vec2(-0.9, 5), vec2(-1, 0), loseRoll);
    const s = repeat(start, NO_INPUT, 5 * TICK_RATE);
    expect(s.phase).toBe('play');
    expect(s.deadPause).toBeNull();
    expect(s.ballOwnerId).toBe(OWNER);
    expect(s.standTackle).toEqual({});
  });

  it('bóng ngoài tầm: giữ D không bắt đầu ra chân', () => {
    const s = step(scene(vec2(0, 5), vec2(-5, 5), vec2(-1, 0), winRoll), D);
    expect(s.standTackle).toEqual({});
  });
});
