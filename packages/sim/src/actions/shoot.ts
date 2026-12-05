import { length, scale, sub, vec2, type Vec2 } from '../math/vec2';
import { GRAVITY, stepBall } from '../physics/ball';
import { HALF_LENGTH } from '../pitch';
import { nextGaussian, type RngState } from '../rng';
import { fatigueFactor, shotAngleErrFor, shotHeightErrFor, shotSpeedFor } from '../stats/params';
import type { BallState, PlayerState, TeamSide } from '../types';
import { deviate } from './aim';
import { footErrorMult, kickFoot } from './foot';

/** Giữ K đủ số tick này (1 s) thì sút hết lực. */
export const MAX_CHARGE_TICKS = 60;
/** Lực khi chỉ chạm nhẹ K (tỉ lệ so với hết lực). */
export const MIN_SHOT_POWER = 0.3;
/** Bấm ngang hết cỡ khi sút thì nhắm lệch khỏi giữa khung thành bấy nhiêu mét. */
export const SHOT_AIM_Y = 1.6;
/** Độ cao đáy bóng (m) dự định khi bóng tới vạch cuối. */
export const SHOT_AIM_HEIGHT = 0.8;
/** Trần vận tốc đứng khi sút (m/s): cú sút nhẹ từ xa đi thấp rồi lăn, không thành bóng bổng. */
export const SHOT_MAX_VZ = 8;

/** Lực sút (MIN_SHOT_POWER…1) theo số tick đã giữ nút sút (D). */
export function shotPower(chargeTicks: number): number {
  const t = Math.min(1, Math.max(0, chargeTicks) / MAX_CHARGE_TICKS);
  return MIN_SHOT_POWER + (1 - MIN_SHOT_POWER) * t;
}

/** Chiều tấn công theo trục x: đội nhà về +x ở hiệp 1, hai đội đổi sân sau giờ nghỉ. */
export function attackSign(team: TeamSide, half: 1 | 2): 1 | -1 {
  return (team === 'home') === (half === 1) ? 1 : -1;
}

/** Điểm nhắm trên vạch cuối khung thành phía `sign`; `aimY` ∈ [−1, 1] lệch về hai cột (toạ độ sân). */
export function shotTarget(sign: 1 | -1, aimY: number): Vec2 {
  const y = Math.min(1, Math.max(-1, aimY)) * SHOT_AIM_Y;
  // 0 + y để không sinh -0 trong state.
  return vec2(sign * HALF_LENGTH, 0 + y);
}

/**
 * Sút từ `from` về `target` với lực `power` (0–1). Sai số góc và độ cao theo Sút, nhân lên khi mệt
 * và theo `errorMult` (AI theo mức độ khó). Hàm thuần: trả về bóng mới và PRNG đã tiến.
 */
export function shootBall(
  shooter: PlayerState,
  from: Vec2,
  target: Vec2,
  power: number,
  rng: RngState,
  errorMult = 1,
): { ball: BallState; rng: RngState } {
  const offset = sub(target, from);
  const dist = length(offset);
  // Sai số chia cho hệ số này: mệt, chân nghịch và errorMult > 1 đều làm sai số lớn hơn.
  const fatigue =
    fatigueFactor(shooter.stamina) /
    errorMult /
    footErrorMult(shooter, kickFoot(shooter, from, dist > 0 ? offset : shooter.facing));
  const [dir, r1] = deviate(
    dist > 0 ? offset : shooter.facing,
    shotAngleErrFor(shooter.stats.shooting) / fatigue,
    rng,
  );
  const [g, r2] = nextGaussian(r1);
  // Lực không hợp lệ (NaN, ≤ 0) coi như chạm nhẹ để bóng luôn có vận tốc hữu hạn.
  const p = Number.isFinite(power) ? Math.min(1, Math.max(MIN_SHOT_POWER, power)) : MIN_SHOT_POWER;
  const speed = shotSpeedFor(shooter.stats.shooting) * p;
  // Vận tốc đứng để (bỏ qua cản gió) đáy bóng ở SHOT_AIM_HEIGHT khi tới khung thành.
  const flightTime = Math.max(dist, 1) / speed;
  const vz =
    SHOT_AIM_HEIGHT / flightTime +
    0.5 * GRAVITY * flightTime +
    (g * shotHeightErrFor(shooter.stats.shooting)) / fatigue;
  return {
    ball: { pos: from, vel: scale(dir, speed), z: 0, vz: Math.min(SHOT_MAX_VZ, Math.max(0, vz)) },
    rng: r2,
  };
}

/** Sút xoáy: lực tối đa chỉ bằng phần này của cú sút thường, sai số nhân hệ số này. */
export const FINESSE_POWER_MULT = 0.85;
export const FINESSE_ERROR_MULT = 0.8;
/** Độ xoáy cạnh của cú sút xoáy (`BallSpin.side`). */
export const FINESSE_SPIN = 0.8;
/** |aimY| trên mức này thì đích lệch hẳn một bên: xoáy cong từ ngoài vào; dưới mức này xoáy theo chân thuận. */
const FINESSE_AIM_DEADZONE = 0.3;
/** Số vòng giải lặp góc phát (mỗi vòng mô phỏng một quỹ đạo không sai số). */
const FINESSE_SOLVE_ITERS = 3;

/** y của bóng khi tâm cắt vạch cuối phía `sign` (mô phỏng bằng chính stepBall, không rng). */
function crossY(
  from: Vec2,
  aimY: number,
  speed: number,
  vz: number,
  side: number,
  sign: 1 | -1,
): number {
  const dir = sub(vec2(sign * HALF_LENGTH, aimY), from);
  const d = scale(dir, speed / length(dir));
  let b: BallState = { pos: from, vel: d, z: 0, vz, spin: { side, top: 0 } };
  for (let i = 0; i < 6 * 60; i++) {
    const next = stepBall(b, 'home').ball;
    if (sign * next.pos.x >= HALF_LENGTH) {
      const t = (sign * HALF_LENGTH - sign * b.pos.x) / (sign * (next.pos.x - b.pos.x) || 1);
      return b.pos.y + (next.pos.y - b.pos.y) * t;
    }
    if (next.vel.x === 0 && next.vel.y === 0) return next.pos.y;
    b = next;
  }
  return b.pos.y;
}

/**
 * Sút xoáy nhắm cùng điểm đích như sút thường (`shotTarget(sign, aimY)`). Đích lệch một bên khung
 * thì bóng đá chếch ra NGOÀI phía đó rồi cong VÀO; đích giữa thì cong theo chân thuận (chân phải
 * cong sang trái người sút). Góc phát giải lặp bằng mô phỏng quỹ đạo để bóng cắt vạch cuối sát đích.
 */
export function finesseShot(
  shooter: PlayerState,
  from: Vec2,
  sign: 1 | -1,
  power: number,
  rng: RngState,
  aimY = 0,
): { ball: BallState; rng: RngState } {
  const target = shotTarget(sign, aimY);
  const dist = length(sub(target, from));
  const p = Math.max(MIN_SHOT_POWER, Math.min(1, Number.isFinite(power) ? power : 0));
  const pow = p * FINESSE_POWER_MULT;
  if (dist < 2 || sign * (HALF_LENGTH - sign * from.x) <= 0) {
    return shootBall(shooter, from, target, pow, rng, FINESSE_ERROR_MULT);
  }
  // Bên phải người sút (quy ước kickFoot) là +y khi tấn công về +x; Magnus side > 0 cong sang phải.
  const rightCoord = sign * target.y;
  let curveRight: boolean;
  if (Math.abs(aimY) > FINESSE_AIM_DEADZONE) curveRight = rightCoord < 0;
  else {
    const foot =
      shooter.foot === 'both' ? kickFoot(shooter, from, sub(target, from)) : shooter.foot;
    curveRight = foot === 'left';
  }
  const side = (curveRight ? 1 : -1) * FINESSE_SPIN;
  const speed = shotSpeedFor(shooter.stats.shooting) * Math.max(MIN_SHOT_POWER, pow);
  // Mô phỏng dùng vz danh định (không sai số), cùng công thức shootBall.
  let launchY = target.y;
  for (let i = 0; i < FINESSE_SOLVE_ITERS; i++) {
    const ft = Math.max(length(sub(vec2(target.x, launchY), from)), 1) / speed;
    const vz = Math.min(SHOT_MAX_VZ, Math.max(0, SHOT_AIM_HEIGHT / ft + 0.5 * GRAVITY * ft));
    launchY -= crossY(from, launchY, speed, vz, side, sign) - target.y;
  }
  const kicked = shootBall(shooter, from, vec2(target.x, launchY), pow, rng, FINESSE_ERROR_MULT);
  return { ball: { ...kicked.ball, spin: { side, top: 0 } }, rng: kicked.rng };
}
