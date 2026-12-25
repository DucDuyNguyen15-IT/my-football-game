import { dot, length, normalize, scale, add, sub, type Vec2 } from '../math/vec2';
import { PLAYER_RADIUS } from '../physics/player';
import { BALL_RADIUS } from '../pitch';
import { controlRadiusAt, turnLossCosFor } from '../stats/params';
import type { BallState, DribbleTouch, PlayerState, TeamSide } from '../types';

/*
 * Kiểm soát bóng: bóng dính chân người dẫn, ai bắt được bóng tự do, mất bóng khi xoay gắt,
 * đổi người điều khiển. Hằng số theo chỉ số nằm ở `stats/params.ts`.
 */

/** Khoảng cách từ tâm cầu thủ tới tâm bóng khi dẫn bóng (m). */
export const DRIBBLE_OFFSET = PLAYER_RADIUS + BALL_RADIUS + 0.1;
/** Đáy bóng cao hơn mức này (m) thì không khống chế được bằng chân/ngực. */
export const CONTROL_HEIGHT = 1;
/** Chiều cao thân người (m): đáy bóng thấp hơn mức này thì bóng chạm thân, cao hơn thì bay qua đầu. */
export const BODY_HEIGHT = 1.9;
/** Bóng chậm hơn mức này (m/s, so với người bị chạm) thì không bật khỏi thân. */
export const BODY_BLOCK_MIN_SPEED = 3;
/** Hệ số nảy khi bóng đập vào thân (thành phần vuông góc mặt thân), và phần vận tốc đứng còn lại. */
export const BODY_RESTITUTION = 0.35;
export const BODY_KEEP_VZ = 0.5;

/** Chạy chậm hơn mức này (m/s) thì xoay thế nào cũng không mất bóng. */
export const TURN_LOSS_MIN_SPEED = 4;

/** Bóng dính chân: đặt trước mặt cầu thủ, chạy cùng vận tốc, nằm trên cỏ. */
export function dribbleBall(player: PlayerState): BallState {
  return {
    pos: add(player.pos, scale(player.facing, DRIBBLE_OFFSET)),
    vel: player.vel,
    z: 0,
    vz: 0,
  };
}

/*
 * Chạm bóng khi đổi hướng (F4): đẩy sang hướng mới hoặc kéo về sau bằng gầm giày. Bóng rời chân một
 * nhịp nhưng vẫn thuộc người dẫn (không xét bắt bóng), nên không đổi chủ nếu không ai tắc/xoạc.
 */
/** Nhịp bóng rời chân (tick). */
export const TOUCH_TICKS = 18;
/** Người chưa xoay xong thì bóng chờ ở hướng mới tới tick này, rồi trôi về trước mặt trong BLEND. */
export const TOUCH_HOLD_TICKS = 60;
export const TOUCH_BLEND_TICKS = 12;
/** Chậm hơn mức này (m/s) thì xoay người tại chỗ, không chạm bóng. */
export const TOUCH_MIN_SPEED = 1.5;
/** Hướng bấm lệch quá 60° mới là đổi hướng; quá ~154° là kéo ngược. */
export const TOUCH_TURN_COS = 0.5;
export const PULL_BACK_COS = -0.9;
/** Giữa nhịp đẩy, bóng ra xa thêm chừng này mét. */
export const PUSH_GAP = 0.45;
/** Mặt đã cùng hướng chạm (~18°) thì hết nhịp. */
const TOUCH_ALIGNED_COS = 0.95;

/** `move` ngược hẳn hướng `from`. */
export function isPullBack(from: Vec2, move: Vec2): boolean {
  return dot(normalize(from), normalize(move)) <= PULL_BACK_COS;
}

/**
 * Người dẫn (trạng thái đầu tick) bấm hướng `move`: trả cú chạm mới, không thì giữ `current`.
 * Đang trong một cú chạm thì chỉ chạm tiếp khi hết nhịp và hướng mới lệch hướng đã chạm.
 */
export function startTouch(
  p: PlayerState,
  move: Vec2,
  ball: BallState,
  current: DribbleTouch | null,
  tick: number,
): DribbleTouch | null {
  if (length(p.vel) < TOUCH_MIN_SPEED || length(move) === 0) return current;
  const dir = normalize(move);
  if (dot(p.facing, dir) >= TOUCH_TURN_COS) return current;
  if (
    current &&
    (tick - current.startTick < TOUCH_TICKS || dot(current.dir, dir) >= TOUCH_TURN_COS)
  )
    return current;
  return {
    playerId: p.id,
    startTick: tick,
    kind: isPullBack(p.facing, dir) ? 'pull' : 'push',
    from: sub(ball.pos, p.pos),
    dir,
  };
}

/** Bóng trong cú chạm; null khi cú chạm đã xong (bóng về dính chân). */
export function touchBall(p: PlayerState, touch: DribbleTouch, tick: number): BallState | null {
  const age = tick - touch.startTick;
  if (age >= TOUCH_HOLD_TICKS + TOUCH_BLEND_TICKS) return null;
  if (age >= TOUCH_TICKS && dot(p.facing, touch.dir) >= TOUCH_ALIGNED_COS) return null;
  const target = scale(touch.dir, DRIBBLE_OFFSET);
  let rel = target;
  if (age < TOUCH_TICKS) {
    const a = (age + 1) / TOUCH_TICKS;
    const ease = 1 - (1 - a) * (1 - a);
    rel = add(scale(touch.from, 1 - ease), scale(target, ease));
    if (touch.kind === 'push') rel = add(rel, scale(touch.dir, PUSH_GAP * 4 * a * (1 - a)));
  } else if (age >= TOUCH_HOLD_TICKS) {
    const a = (age - TOUCH_HOLD_TICKS + 1) / TOUCH_BLEND_TICKS;
    rel = add(scale(target, 1 - a), scale(p.facing, DRIBBLE_OFFSET * a));
  }
  return { pos: add(p.pos, rel), vel: p.vel, z: 0, vz: 0 };
}

/**
 * Cầu thủ khống chế được bóng tự do: gần bóng nhất trong bán kính khống chế của chính người đó
 * (theo Rê bóng, co lại khi bóng lao nhanh so với người — `controlRadiusAt`), bóng không quá cao. Bằng khoảng cách thì người đứng trước trong mảng thắng.
 * @param lockedId người đang bị khoá chạm bóng (vừa chuyền/sút/mất bóng), null nếu không có.
 */
export function findCapturer(
  players: readonly PlayerState[],
  ball: BallState,
  lockedId: string | null,
): string | null {
  if (ball.z > CONTROL_HEIGHT) return null;
  let best: string | null = null;
  let bestDist = Infinity;
  for (const p of players) {
    if (p.id === lockedId) continue;
    const dist = length(sub(ball.pos, p.pos));
    const radius = controlRadiusAt(p.stats.dribbling, length(sub(ball.vel, p.vel)));
    if (dist <= radius && dist < bestDist) {
      best = p.id;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Người dẫn bóng mất bóng khi đang chạy nhanh mà bấm hướng lệch quá xa hướng chạy;
 * góc chịu được tăng theo Rê bóng. Tất định, không dùng PRNG.
 */
export function losesBallOnTurn(player: PlayerState, move: Vec2): boolean {
  const speed = length(player.vel);
  if (speed < TURN_LOSS_MIN_SPEED || length(move) === 0) return false;
  const cos = dot(normalize(player.vel), normalize(move));
  return cos < turnLossCosFor(player.stats.dribbling);
}

/** Điểm chắn nằm trước người dẫn bóng chừng này mét, về phía khung thành nhà. */
export const COVER_AHEAD = 3;
/** Người đứng sau bóng (xa khung thành nhà hơn người dẫn bóng) bị cộng thêm chừng này mét. */
export const BEHIND_BALL_PENALTY = 10;

/**
 * Đổi người khi đối thủ dẫn bóng: cầu thủ ngoài sân gần điểm chắn trước mặt người dẫn bóng nhất
 * (về phía khung thành nhà `ownGoal`); người đã bị vượt qua (đứng sau bóng) bị phạt
 * BEHIND_BALL_PENALTY nên chỉ được chọn khi không còn ai đứng chắn. Trừ người đang điều khiển;
 * không còn ai khác thì giữ nguyên `currentId`.
 */
export function chooseDefensiveSwitchTarget(
  players: readonly PlayerState[],
  team: TeamSide,
  carrier: PlayerState,
  ownGoal: Vec2,
  currentId: string,
): string {
  const toGoal = normalize(sub(ownGoal, carrier.pos));
  const cover = add(carrier.pos, scale(toGoal, COVER_AHEAD));
  let best = currentId;
  let bestScore = Infinity;
  for (const p of players) {
    if (p.team !== team || p.position === 'GK' || p.id === currentId) continue;
    const behind = dot(sub(p.pos, carrier.pos), toGoal) < 0;
    const score = length(sub(p.pos, cover)) + (behind ? BEHIND_BALL_PENALTY : 0);
    if (score < bestScore) {
      best = p.id;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Cầu thủ ngoài sân cùng đội gần bóng nhất, trừ người đang điều khiển.
 * Không còn ai khác thì giữ nguyên `currentId`.
 */
export function chooseSwitchTarget(
  players: readonly PlayerState[],
  team: TeamSide,
  ballPos: Vec2,
  currentId: string,
): string {
  let best = currentId;
  let bestDist = Infinity;
  for (const p of players) {
    if (p.team !== team || p.position === 'GK' || p.id === currentId) continue;
    const dist = length(sub(p.pos, ballPos));
    if (dist < bestDist) {
      best = p.id;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Bóng tự do mà không ai khống chế được vẫn đập vào thân người (trừ thủ môn) nếu đường đi
 * `from` → `ball` cắt qua bán kính thân khi đáy bóng thấp hơn BODY_HEIGHT: bật ra, mất bớt tốc độ.
 * Người bị chạm sớm nhất trong tick bị trúng (bằng nhau → người đứng trước trong mảng).
 * Tất định, không dùng PRNG.
 */
export function bodyBlock(
  players: readonly PlayerState[],
  from: BallState,
  ball: BallState,
  lockedId: string | null,
): { ball: BallState; player: PlayerState } | null {
  if (ball.z >= BODY_HEIGHT) return null;
  const seg = sub(ball.pos, from.pos);
  const segLen2 = dot(seg, seg);
  const reach = PLAYER_RADIUS + BALL_RADIUS;
  let best: { p: PlayerState; t: number } | null = null;
  for (const p of players) {
    if (p.id === lockedId || p.position === 'GK') continue;
    // Lúc bóng chạm mép thân: nghiệm nhỏ của |from + t·seg − p| = reach, t ∈ [0, 1] (chống xuyên khi bóng rất nhanh).
    const d = sub(from.pos, p.pos);
    const c = dot(d, d) - reach * reach;
    const b = dot(d, seg);
    const disc = b * b - segLen2 * c;
    if (segLen2 === 0 || disc < 0) continue;
    const t = c <= 0 ? 0 : (-b - Math.sqrt(disc)) / segLen2;
    if (t >= 0 && t <= 1 && (!best || t < best.t)) best = { p, t };
  }
  if (!best) return null;
  const { p, t } = best;
  const at = add(from.pos, scale(seg, t));
  const dist = length(sub(at, p.pos));
  if (dist === 0) return null;
  const n = scale(sub(at, p.pos), 1 / dist);
  const rel = sub(ball.vel, p.vel);
  const vn = dot(rel, n);
  if (length(rel) < BODY_BLOCK_MIN_SPEED || vn >= 0) return null;
  const out = sub(rel, scale(n, (1 + BODY_RESTITUTION) * vn));
  return {
    player: p,
    ball: {
      pos: add(p.pos, scale(n, PLAYER_RADIUS + BALL_RADIUS)),
      vel: add(p.vel, out),
      z: ball.z,
      vz: ball.vz * BODY_KEEP_VZ,
    },
  };
}
