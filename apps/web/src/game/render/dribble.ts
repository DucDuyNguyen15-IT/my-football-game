/**
 * Bóng của người đang dẫn (F19), thuần (không Three.js), chỉ để vẽ: sim vẫn tính bóng sát chân. Mỗi lần
 * bàn chân của clip đi/chạy vung tới trước là một lần chạm: bóng lăn ra rồi người đuổi kịp ở lần chạm sau.
 * Toạ độ tính tương đối với người (mặt sân x, y của sim) nên người di chuyển mượt thì bóng cũng mượt.
 */
import { DRIBBLE_OFFSET, HALF_LENGTH, HALF_WIDTH } from '@pitch/sim';

export interface Vec {
  x: number;
  y: number;
}
export type Foot = 'left' | 'right';

/** Lần bàn chân vung tới trước sắp tới: sau `sec` giây, bóng nằm ở `ahead` / `side` (m, trái dương). */
export interface FootContact {
  foot: Foot;
  sec: number;
  ahead: number;
  side: number;
}

export interface CarryInput {
  /** Hướng thân đang vẽ (đơn vị). */
  heading: Vec;
  speed: number;
  /** Cú đổi hướng của sim: bóng đi trước sang hướng mới, thân xoay theo sau. */
  push: { startTick: number; dir: Vec } | null;
  /** Lần chạm kế tiếp cách ít nhất `minSec`, của `foot` (null: chân nào cũng được); null nếu clip không có. */
  contact: (minSec: number, foot: Foot | null) => FootContact | null;
}

/** Hai lần chạm cách nhau ít nhất chừng này (s). */
const MIN_TOUCH_SEC = 0.22;
/** Một nhịp dài nhất (s): bước đi chậm mà bất chợt chạy lại thì bóng không nằm chờ hết bước cũ. */
const MAX_TOUCH_SEC = 0.45;
/** Không có nhịp chân (đứng, clip một lần): bóng về chân trong chừng này (s). */
const IDLE_TOUCH_SEC = 0.3;
/** Nhanh hơn mức này (m/s) thì chỉ chạm một chân, cách một bước. */
const ONE_FOOT_SPEED = 6.8;
/** Bóng lăn xa thêm chừng này mét cho mỗi m/s, tối đa `MAX_GAP`. */
const GAP_PER_SPEED = 0.045;
const MAX_GAP = 0.4;
/** Tốc độ (1/s) hướng bóng xoay theo thân. */
const FOLLOW_RATE = 12;
/** Hướng bấm lệch thân quá góc này (cos) là quay đầu. */
const FLIP_COS = -0.2;
/** Nhịp chân trong clip lệch dự tính ít hơn chừng này (s) thì bám theo clip. */
const SYNC_SEC = 0.15;
/** Bám nhịp dần (giây chỉnh mỗi giây) để bóng không vọt khi đổi clip. */
const SYNC_RATE = 0.5;
/** Đà cũ của bóng mang sang nhịp mới (m, tối đa). */
const MAX_CARRY = 1.2;

const len = (v: Vec) => Math.hypot(v.x, v.y);
const clampLen = (v: Vec, max: number): Vec => {
  const l = len(v);
  return l > max ? { x: (v.x * max) / l, y: (v.y * max) / l } : v;
};

export class CarriedBall {
  private from: Vec = { x: 0, y: 0 };
  /** Đà của bóng ở đầu nhịp (m trên cả nhịp). */
  private kick: Vec = { x: 0, y: 0 };
  private gap = 0;
  /** Phần nhịp đã qua 0..1, và số giây còn lại. */
  private a = 0;
  private left = IDLE_TOUCH_SEC;
  private at: Omit<FootContact, 'sec'> = { foot: 'right', ahead: DRIBBLE_OFFSET, side: 0 };
  private dir: Vec;
  private pushTick: number | null = null;
  /** Nhịp đang chạy là cú đẩy sang hướng mới: giữ hướng đẩy tới lần chạm sau, không kéo về thân. */
  private pushing = false;
  private rel: Vec;
  private vel: Vec;

  /** Bắt đầu dẫn: bóng đang ở `rel`, chạy `vel` (m/s) so với người. */
  constructor(rel: Vec, vel: Vec, input: CarryInput) {
    this.rel = rel;
    this.vel = vel;
    this.dir = input.heading;
    this.pushTick = input.push?.startTick ?? null;
    this.touch(input, 0);
  }

  /** Bắt đầu một nhịp từ chỗ bóng đang nằm; `gap` = bóng lăn ra xa thêm (m). */
  private touch(input: CarryInput, gap: number): void {
    const foot = input.speed > ONE_FOOT_SPEED ? this.at.foot : null;
    const next = input.contact(MIN_TOUCH_SEC, foot);
    this.at = next ?? { ...this.at, ahead: DRIBBLE_OFFSET, side: 0 };
    this.left = Math.min(MAX_TOUCH_SEC, next?.sec ?? IDLE_TOUCH_SEC);
    this.from = this.rel;
    this.gap = gap;
    this.pushing = false;
    const k = 0.35 * this.left;
    this.kick = clampLen({ x: this.vel.x * k, y: this.vel.y * k }, MAX_CARRY);
    this.a = 0;
  }

  /** Tiến `dt` giây, trả vị trí bóng so với người. */
  step(dt: number, input: CarryInput): Vec {
    if (dt <= 0) return this.rel;
    const { heading, push } = input;
    const gap = Math.min(MAX_GAP, input.speed * GAP_PER_SPEED);
    // Bấm ngược hẳn thì chờ tới khi thân bắt đầu quay lại mới kéo bóng qua dưới thân.
    if (
      push &&
      push.startTick !== this.pushTick &&
      push.dir.x * heading.x + push.dir.y * heading.y > FLIP_COS
    ) {
      this.pushTick = push.startTick;
      this.dir = push.dir;
      this.touch(input, gap);
      this.pushing = true;
    } else if (!this.pushing) {
      const f = 1 - Math.exp(-FOLLOW_RATE * dt);
      const d = {
        x: this.dir.x + (heading.x - this.dir.x) * f,
        y: this.dir.y + (heading.y - this.dir.y) * f,
      };
      const l = len(d);
      this.dir = { x: d.x / l, y: d.y / l };
    }

    // Clip phát nhanh/chậm theo tốc độ: bám lại thời điểm chân vung tới của chính clip.
    const next = input.contact(0, this.at.foot);
    const drift = next ? next.sec - this.left : 0;
    if (Math.abs(drift) < SYNC_SEC)
      this.left += Math.min(SYNC_RATE * dt, Math.max(-SYNC_RATE * dt, drift));
    this.a += (1 - this.a) * Math.min(1, dt / Math.max(this.left, dt));
    this.left -= dt;

    const { a, dir, from, kick } = this;
    const { ahead, side } = this.at;
    const end = { x: dir.x * ahead + dir.y * side, y: dir.y * ahead - dir.x * side };
    const s = a * a * (3 - 2 * a);
    const h = a * (1 - a) * (1 - a);
    // Ma sát đều = parabol: ra xa nhất giữa nhịp rồi người đuổi kịp.
    const out = this.gap * 4 * a * (1 - a);
    const rel = {
      x: from.x + (end.x - from.x) * s + kick.x * h + dir.x * out,
      y: from.y + (end.y - from.y) * s + kick.y * h + dir.y * out,
    };
    this.vel = { x: (rel.x - this.rel.x) / dt, y: (rel.y - this.rel.y) / dt };
    this.rel = rel;
    if (this.a >= 1) {
      // Bàn chân vừa tới: cú chạm thay hẳn đà cũ.
      this.vel = { x: 0, y: 0 };
      this.touch(input, input.speed < 0.6 ? 0 : gap);
    }
    return rel;
  }
}

/** Bóng (bán kính 0,11 m) không vào gần tâm chân người khác hơn chừng này (m). */
export const LEG_CLEARANCE = 0.36;

/** Độ lệch đẩy bóng ở `ball` ra khỏi chân những người khác; (0, 0) nếu không chạm ai. */
export function legPush(ball: Vec, others: Iterable<Vec>): Vec {
  let best: Vec = { x: 0, y: 0 };
  let bestDepth = 0;
  for (const p of others) {
    const d = { x: ball.x - p.x, y: ball.y - p.y };
    const l = len(d);
    const depth = LEG_CLEARANCE - l;
    if (depth <= bestDepth) continue;
    bestDepth = depth;
    best = l > 1e-6 ? { x: (d.x * depth) / l, y: (d.y * depth) / l } : { x: depth, y: 0 };
  }
  return best;
}

/** Bóng vẽ không ra ngoài vạch khi sim chưa cho bóng ra. */
export const keepInPitch = (p: Vec): Vec => ({
  x: Math.min(HALF_LENGTH, Math.max(-HALF_LENGTH, p.x)),
  y: Math.min(HALF_WIDTH, Math.max(-HALF_WIDTH, p.y)),
});
