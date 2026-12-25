import { add, length, normalize, scale, sub, vec2, type Vec2 } from '../math/vec2';
import { isInPenaltyArea } from '../pitch';
import { nextFloat, nextGaussian, type RngState } from '../rng';
import { CONTROL_HEIGHT } from '../rules/possession';
import { GK_REACH_HEIGHT } from '../stats/params';
import type { BallState, PlayerState, TeamSide } from '../types';
import { choosePassTarget } from './pass';
import { attackSign, shootBall, shotTarget } from './shoot';

/*
 * Bóng bổng cao hơn tầm khống chế bằng chân (CONTROL_HEIGHT): thủ môn trong vòng cấm nhà bắt dính,
 * không thì cầu thủ gần nhất trong tầm đánh đầu. Chỉ dùng + − × ÷ sqrt để tất định.
 */

/** Bật nhảy đánh đầu tới bóng cao chừng này (m). */
export const HEADER_MAX_Z = 2.5;
/** Tâm bóng cách người không quá chừng này (m, phương ngang) thì đánh đầu được. */
export const HEADER_REACH = 0.9;
/** Thủ môn băng ra bắt bóng bổng trong tầm này (m). */
export const KEEPER_CLAIM_REACH = 1.3;
/** Đánh đầu ghi bàn: lực và sai số so với sút chân. */
export const HEADER_SHOT_POWER = 0.5;
export const HEADER_SHOT_ERROR_MULT = 1.6;
/** Đánh đầu phá/chuyền: tốc độ ngang (m/s), vận tốc đứng (m/s), độ lệch hướng (tỉ lệ ngang). */
export const HEADER_PASS_SPEED = 11;
export const HEADER_PASS_VZ = 3;
export const HEADER_PASS_SPREAD = 0.25;
/** Máy đánh đầu chuyền: đồng đội phía trước trong tầm này (m), không bị đối thủ kèm sát hơn HEADER_MATE_SPACE. */
export const HEADER_PASS_RANGE = 12;
export const HEADER_MATE_SPACE = 2;
/** Không đánh đầu thì bóng đang rơi, đáy thấp hơn mức này (m), được đỡ bằng ngực/đùi. */
export const CHEST_MAX_Z = 1.5;

/** Thủ môn (không bị cấm dùng tay vì bóng chuyền về) bắt bóng bổng trong vòng cấm nhà, null nếu không. */
export function keeperClaim(
  players: readonly PlayerState[],
  ball: BallState,
  half: 1 | 2,
  lockedId: string | null,
  backPass: TeamSide | null,
): PlayerState | null {
  if (ball.z <= CONTROL_HEIGHT || ball.z > GK_REACH_HEIGHT) return null;
  for (const p of players) {
    if (p.position !== 'GK' || p.id === lockedId || p.team === backPass) continue;
    if (!isInPenaltyArea(p.pos, -attackSign(p.team, half) as 1 | -1)) continue;
    if (length(sub(ball.pos, p.pos)) <= KEEPER_CLAIM_REACH) return p;
  }
  return null;
}

/** Người chơi nạp lực rồi thả D: lực 0.3–1, hướng sút `aimY` (-1…1), hướng mũi tên `dir` (null = hướng tấn công). */
export interface HumanHeader {
  power: number;
  aimY: number;
  dir: Vec2 | null;
}

/**
 * Cầu thủ `p` đánh đầu bóng `ball` nếu bóng trong cửa sổ độ cao và tầm với, null nếu không. Trong
 * vòng cấm đối phương: sút (đích ngẫu nhiên khi AI; `human` thì về `shotTarget(sign, aimY)` với lực
 * đã nạp); ngoài đó: chuyền theo hướng tấn công / mũi tên (máy: về phía `aim`), tốc độ theo lực của người chơi.
 */
export function headerKick(
  p: PlayerState,
  ball: BallState,
  half: 1 | 2,
  rng: RngState,
  human?: HumanHeader,
  aim?: Vec2,
): { ball: BallState; shot: boolean; rng: RngState } | null {
  if (ball.z <= CONTROL_HEIGHT || ball.z > HEADER_MAX_Z) return null;
  if (length(sub(ball.pos, p.pos)) > HEADER_REACH) return null;
  const sign = attackSign(p.team, half);
  if (isInPenaltyArea(p.pos, sign)) {
    let aimY: number;
    let power = HEADER_SHOT_POWER;
    if (human) {
      aimY = human.aimY;
      power = human.power;
    } else {
      const [aim, r0] = nextFloat(rng);
      rng = r0;
      aimY = aim * 2 - 1;
    }
    const target = shotTarget(sign, aimY);
    const kicked = shootBall(p, ball.pos, target, power, rng, HEADER_SHOT_ERROR_MULT);
    // Bóng rời đầu ở độ cao đang bay: bớt vận tốc đứng để bóng cắm xuống khung thành.
    const flight = Math.max(length(sub(target, ball.pos)), 1) / length(kicked.ball.vel);
    return {
      ball: { ...kicked.ball, z: ball.z, vz: kicked.ball.vz - ball.z / flight },
      shot: true,
      rng: kicked.rng,
    };
  }
  const wanted = (human ? human.dir : aim) ?? add(vec2(sign, 0), p.facing);
  const dir = normalize(length(wanted) > 0 ? wanted : vec2(sign, 0));
  const [g, r1] = nextGaussian(rng);
  const across = vec2(-dir.y, dir.x);
  const out = normalize(add(dir, scale(across, g * HEADER_PASS_SPREAD)));
  const speed = human ? HEADER_PASS_SPEED * (0.5 + human.power) : HEADER_PASS_SPEED;
  return {
    ball: { pos: ball.pos, z: ball.z, vz: HEADER_PASS_VZ, vel: scale(out, speed) },
    shot: false,
    rng: r1,
  };
}

/**
 * Máy có lý do đánh đầu không (F6): trong vòng cấm đối phương (dứt điểm), trong vòng cấm nhà (phá),
 * hoặc có đồng đội trống phía trước (`aim` là hướng tới người đó). Null = không, để bóng rơi mà đỡ.
 */
function headerReason(
  p: PlayerState,
  players: readonly PlayerState[],
  ball: BallState,
  half: 1 | 2,
): { aim?: Vec2 } | null {
  const sign = attackSign(p.team, half);
  if (isInPenaltyArea(p.pos, sign) || isInPenaltyArea(p.pos, -sign as 1 | -1)) return {};
  const open = players.filter(
    (q) =>
      q.team === p.team &&
      !players.some((o) => o.team !== p.team && length(sub(o.pos, q.pos)) < HEADER_MATE_SPACE),
  );
  const mate = choosePassTarget(open, p, vec2(sign, 0), HEADER_PASS_RANGE, 'lob');
  return mate ? { aim: sub(mate.pos, ball.pos) } : null;
}

/**
 * Cầu thủ (không phải thủ môn) gần bóng nhất trong tầm đánh đầu VÀ có lý do đánh đầu
 * (`headerReason`). Chỉ dùng cho AI: người chơi đánh đầu bằng `headerKick`.
 */
export function tryHeader(
  players: readonly PlayerState[],
  ball: BallState,
  half: 1 | 2,
  eligible: (p: PlayerState) => boolean,
  rng: RngState,
): { header: PlayerState; ball: BallState; shot: boolean; rng: RngState } | null {
  if (ball.z <= CONTROL_HEIGHT || ball.z > HEADER_MAX_Z) return null;
  let best: { p: PlayerState; aim?: Vec2 } | null = null;
  let bestDist = HEADER_REACH;
  for (const p of players) {
    if (p.position === 'GK' || !eligible(p)) continue;
    const d = length(sub(ball.pos, p.pos));
    if (d > bestDist) continue;
    const reason = headerReason(p, players, ball, half);
    if (!reason) continue;
    best = { p, ...reason };
    bestDist = d;
  }
  if (!best) return null;
  const kick = headerKick(best.p, ball, half, rng, undefined, best.aim);
  if (!kick) return null;
  return { header: best.p, ...kick };
}
