import { add, dot, length, normalize, scale, sub, vec2, type Vec2 } from '../math/vec2';
import { stepPlayer } from '../physics/player';
import { nextFloat, seedRng, type RngState } from '../rng';
import { DRIBBLE_OFFSET } from '../rules/possession';
import type { BallState, PlayerState, SkillKind, SkillMove } from '../types';

/*
 * Động tác kỹ thuật khi dẫn bóng (F21): Shift + hướng. Thiếu sao thì không làm được; dư sao thì nhanh
 * hơn và ít hỏng hơn. Tất định: chỉ gieo rng một lần lúc bắt đầu.
 */
export interface SkillSpec {
  /** Sao kỹ thuật tối thiểu. */
  stars: number;
  /** Số tick của động tác khi vừa đủ sao. */
  ticks: number;
  /** Phần động tác (0..1) đổi sang hướng ra. */
  cutAt: number;
  /** Khoảng (0..1) bóng được che: tắc đứng vào lúc này là hụt. */
  safe: readonly [number, number];
}

export const SKILLS: Record<SkillKind, SkillSpec> = {
  stepover: { stars: 2, ticks: 46, cutAt: 0.5, safe: [0.3, 0.75] },
  hook: { stars: 3, ticks: 40, cutAt: 0.4, safe: [0.3, 0.8] },
  roulette: { stars: 4, ticks: 56, cutAt: 0.5, safe: [0.2, 0.85] },
};
/** Cruyff là hình của cú kéo bóng ngược hướng (`DribbleTouch` kind `pull`), luật không đổi. */
export const CRUYFF_STARS = 3;

/** Mỗi sao dư làm động tác ngắn đi chừng này. */
export const SKILL_FASTER_PER_STAR = 0.08;
export const SKILL_FAIL_BASE = 0.22;
export const SKILL_FAIL_PER_STAR = 0.08;
/** Mỗi điểm Rê bóng trên/dưới 70 giảm/tăng chừng này. */
export const SKILL_FAIL_PER_DRIBBLING = 0.004;
export const SKILL_FAIL_RANGE = [0.02, 0.4] as const;
/** Hỏng: bóng văng ra ở phần này của động tác, nhanh hơn người chừng này m/s. */
export const SKILL_FAIL_AT = 0.55;
export const SKILL_FAIL_SPEED = 3;
/** Chờ sau khi xong một động tác, và quãng đầu của nó bẻ hướng không tuột bóng. */
export const SKILL_COOLDOWN_TICKS = 90;
export const SKILL_GRACE_TICKS = 24;
/** Đảo chân ra chéo 45° so với hướng chạy. */
const STEPOVER_COS = Math.SQRT1_2;
/** Tốc độ (so với chạy thường) trong nửa đầu động tác. */
const SETUP_PACE = 0.75;
/** Số tick bẻ vận tốc sang hướng ra, và phần tốc độ giữ lại. */
const CUT_TICKS = 8;
const CUT_KEEP = 0.9;
/** Người tắc đứng ngay trên hướng ra (~37°) thì vẫn lấy được bóng. */
const IN_PATH_COS = 0.8;

export const skillStars = (p: PlayerState): number => p.skillMoves ?? 1;

/** Động tác ứng với hướng bấm: không bấm / hướng tới = đảo chân, sang bên = gảy má ngoài, ngược = roulette. */
export function skillKindFor(facing: Vec2, move: Vec2): SkillKind {
  if (length(move) === 0) return 'stepover';
  const cos = dot(facing, normalize(move));
  return cos >= 0.5 ? 'stepover' : cos > -0.5 ? 'hook' : 'roulette';
}

export function skillFailChance(p: PlayerState, kind: SkillKind): number {
  const extra = skillStars(p) - SKILLS[kind].stars;
  const chance =
    SKILL_FAIL_BASE -
    SKILL_FAIL_PER_STAR * extra -
    SKILL_FAIL_PER_DRIBBLING * (p.stats.dribbling - 70);
  return Math.min(SKILL_FAIL_RANGE[1], Math.max(SKILL_FAIL_RANGE[0], chance));
}

/** Hướng chéo ra xa đối thủ gần nhất phía trước. */
function stepoverExit(p: PlayerState, players: readonly PlayerState[]): Vec2 {
  const f = p.facing;
  const left = vec2(-f.y, f.x);
  let near: PlayerState | null = null;
  for (const o of players) {
    if (o.team === p.team || dot(sub(o.pos, p.pos), f) < 0) continue;
    if (!near || length(sub(o.pos, p.pos)) < length(sub(near.pos, p.pos))) near = o;
  }
  const side = near && dot(sub(near.pos, p.pos), left) > 0 ? -1 : 1;
  return normalize(add(scale(f, STEPOVER_COS), scale(left, side * STEPOVER_COS)));
}

/** Bắt đầu động tác; null khi thiếu sao (không gieo rng). */
export function startSkill(
  p: PlayerState,
  move: Vec2,
  players: readonly PlayerState[],
  tick: number,
  rng: RngState,
): { skill: SkillMove; rng: RngState } | null {
  const kind = skillKindFor(p.facing, move);
  const spec = SKILLS[kind];
  const extra = skillStars(p) - spec.stars;
  if (extra < 0) return null;
  const [roll, next] = nextFloat(rng);
  return {
    skill: {
      playerId: p.id,
      kind,
      startTick: tick,
      ticks: Math.round(spec.ticks * (1 - SKILL_FASTER_PER_STAR * extra)),
      from: p.facing,
      dir:
        kind === 'stepover'
          ? stepoverExit(p, players)
          : kind === 'hook'
            ? normalize(move)
            : p.facing,
      fail: roll < skillFailChance(p, kind),
    },
    rng: next,
  };
}

/** Tiến độ 0..1 của động tác ở `tick`. */
export const skillProgress = (s: SkillMove, tick: number): number => (tick - s.startTick) / s.ticks;

/** Người làm động tác: chậm lại lấy đà, bẻ vận tốc sang hướng ra rồi bứt tốc. */
export function skillStep(p: PlayerState, s: SkillMove, tick: number): PlayerState {
  const cutTick = Math.round(s.ticks * SKILLS[s.kind].cutAt);
  const age = tick - s.startTick;
  if (age < cutTick) return stepPlayer(p, scale(s.from, SETUP_PACE), false);
  const moved = stepPlayer(p, s.dir, true);
  const speed = length(moved.vel);
  if (age >= cutTick + CUT_TICKS || speed === 0) return moved;
  const a = (age - cutTick + 1) / CUT_TICKS;
  const heading = add(scale(s.from, 1 - a), scale(s.dir, a));
  if (length(heading) === 0) return moved;
  const dir = normalize(heading);
  return { ...moved, vel: scale(dir, Math.max(speed, length(p.vel) * CUT_KEEP)), facing: dir };
}

/** Bóng trong động tác: gần chân, theo hướng vào rồi trôi sang hướng ra. */
export function skillBall(p: PlayerState, s: SkillMove, tick: number): BallState {
  const t = skillProgress(s, tick);
  const cut = SKILLS[s.kind].cutAt;
  const a = Math.min(1, Math.max(0, (t - cut + 0.15) / 0.3));
  const ease = a * a * (3 - 2 * a);
  const mix = add(scale(s.from, 1 - ease), scale(s.dir, ease));
  return {
    pos: add(p.pos, scale(length(mix) > 0 ? normalize(mix) : s.dir, DRIBBLE_OFFSET)),
    vel: p.vel,
    z: 0,
    vz: 0,
  };
}

/** Tắc đứng vào người đang làm động tác có hụt không: bóng đang được che và người tắc không chắn hướng ra. */
export function skillBeatsTackle(
  s: SkillMove,
  owner: PlayerState,
  tackler: PlayerState,
  tick: number,
): boolean {
  const t = skillProgress(s, tick);
  const [from, to] = SKILLS[s.kind].safe;
  if (s.fail || t < from || t > to) return false;
  const d = sub(tackler.pos, owner.pos);
  return length(d) === 0 || dot(normalize(d), s.dir) < IN_PATH_COS;
}

/** Máy chỉ tính làm động tác khi có đối thủ chặn trước mặt trong tầm này (m). */
export const AI_SKILL_RANGE = [1.2, 2.6] as const;
/** Xác suất mỗi lần cầm bóng cho mỗi sao từ 2 trở lên. */
export const AI_SKILL_RATE_PER_STAR = 0.12;

/**
 * Hướng bấm cho máy khi muốn làm động tác, null = không làm. Roll cố định theo lượt cầm bóng nên không
 * tiêu rng của trận; động tác chọn trong các động tác đủ sao.
 */
export function aiSkillMove(
  p: PlayerState,
  index: number,
  players: readonly PlayerState[],
  ownerSinceTick: number,
): Vec2 | null {
  const stars = skillStars(p);
  if (stars < SKILLS.stepover.stars || length(p.vel) < 2) return null;
  const [roll, next] = nextFloat(seedRng(ownerSinceTick * 53 + index));
  if (roll >= AI_SKILL_RATE_PER_STAR * (stars - 1)) return null;
  const blocked = players.some((o) => {
    if (o.team === p.team) return false;
    const d = sub(o.pos, p.pos);
    const dist = length(d);
    return dist >= AI_SKILL_RANGE[0] && dist <= AI_SKILL_RANGE[1] && dot(d, p.facing) / dist > 0.6;
  });
  if (!blocked) return null;
  const [pick, last] = nextFloat(next);
  if (stars >= SKILLS.roulette.stars && pick < 0.3) return scale(p.facing, -1);
  if (stars >= SKILLS.hook.stars && pick < 0.65) {
    const side = nextFloat(last)[0] < 0.5 ? -1 : 1;
    return vec2(-p.facing.y * side, p.facing.x * side);
  }
  return p.facing;
}
