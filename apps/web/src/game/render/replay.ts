/**
 * Phát lại quay chậm sau bàn thắng (task 5.21f), thuần (không Three.js) để test. Sim bất biến nên
 * chỉ cần giữ tham chiếu các `MatchState` gần nhất trong buffer vòng; phát lại là vẽ lại chúng
 * chậm hơn, sim đứng yên trong lúc đó.
 */
import {
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GOAL_WIDTH,
  HALF_LENGTH,
  TICK_DT,
  type MatchState,
  type Vec2,
} from '@pitch/sim';
import type { CameraState, Vec3 } from './camera';

/** Tốc độ phát lại so với thời gian thực. */
export const REPLAY_SPEED = 0.35;
/** Phát lại chừng này tick trước khi bóng vào lưới… */
export const REPLAY_BEFORE_TICKS = 210;
/** …và chừng này tick sau đó (bóng rung lưới). */
export const REPLAY_AFTER_TICKS = 50;
/** Phát lại bắt đầu sau bàn thắng chừng này tick: chừa chỗ xem ăn mừng, vẫn trong `GOAL_PAUSE_TICKS`. */
export const REPLAY_START_TICKS = 110;
/** Buffer phải với tới đầu đoạn phát lại dù đã chờ thêm phần ăn mừng. */
export const REPLAY_TICKS = REPLAY_BEFORE_TICKS + REPLAY_START_TICKS;

/** Buffer vòng giữ `capacity` trạng thái mới nhất. */
export class ReplayBuffer {
  private readonly items: MatchState[] = [];
  private start = 0;

  constructor(private readonly capacity = REPLAY_TICKS) {}

  push(state: MatchState): void {
    if (this.items.length < this.capacity) {
      this.items.push(state);
      return;
    }
    this.items[this.start] = state;
    this.start = (this.start + 1) % this.capacity;
  }

  /** Các trạng thái từ cũ tới mới. */
  frames(): MatchState[] {
    return [...this.items.slice(this.start), ...this.items.slice(0, this.start)];
  }

  clear(): void {
    this.items.length = 0;
    this.start = 0;
  }
}

/** Bỏ phần chờ xem ăn mừng ở cuối buffer: phát lại chỉ tới `REPLAY_AFTER_TICKS` sau bàn thắng. */
export const replayFrames = (frames: readonly MatchState[]): MatchState[] =>
  frames.slice(0, REPLAY_AFTER_TICKS - REPLAY_START_TICKS);

export interface Replay {
  readonly frames: readonly MatchState[];
  /** Vị trí phát (tính bằng tick, có phần lẻ để nội suy). */
  readonly head: number;
  /** Khung bóng vừa vào lưới (−1 nếu highlight không phải bàn thắng). */
  readonly goalIndex: number;
  /** Khung thành bị ghi bàn / tình huống xảy ra: +1 bên phải (x > 0), −1 bên trái. */
  readonly side: 1 | -1;
  readonly done: boolean;
  /** Khung hình vừa rồi đi qua khoảnh khắc bàn thắng. */
  readonly crossedGoal: boolean;
}

export function startReplay(
  frames: readonly MatchState[],
  side: 1 | -1,
  goalIndex = Math.max(0, frames.length - 1 - REPLAY_AFTER_TICKS),
): Replay {
  return {
    frames,
    head: 0,
    goalIndex,
    side,
    done: frames.length < 2,
    crossedGoal: false,
  };
}

export function advanceReplay(r: Replay, dt: number): Replay {
  const last = r.frames.length - 1;
  const head = Math.min(last, r.head + (dt * REPLAY_SPEED) / TICK_DT);
  return {
    ...r,
    head,
    done: head >= last,
    crossedGoal: r.goalIndex >= 0 && r.head < r.goalIndex && head >= r.goalIndex,
  };
}

/** Hai khung kề nhau quanh vị trí phát + tỉ lệ nội suy giữa chúng. */
export function replayFrame(r: Replay): { prev: MatchState; curr: MatchState; alpha: number } {
  const last = r.frames.length - 1;
  const base = Math.floor(r.head);
  if (base >= last) {
    const end = r.frames[last] as MatchState;
    return { prev: end, curr: end, alpha: 1 };
  }
  return {
    prev: r.frames[base] as MatchState,
    curr: r.frames[base + 1] as MatchState,
    alpha: r.head - base,
  };
}

/** Ba góc camera khi phát lại (F16). */
export const REPLAY_CAMERA_MODES = ['broadcast', 'behind_goal', 'follow_ball'] as const;
export type ReplayCameraMode = (typeof REPLAY_CAMERA_MODES)[number];
/** Mặc định giữ góc theo bóng để tương thích hành vi cũ. */
export const DEFAULT_REPLAY_CAMERA: ReplayCameraMode = 'follow_ball';

/** Chuyển sang góc camera kế tiếp theo vòng. */
export function nextReplayCamera(mode: ReplayCameraMode): ReplayCameraMode {
  const i = REPLAY_CAMERA_MODES.indexOf(mode);
  return REPLAY_CAMERA_MODES[(i + 1) % REPLAY_CAMERA_MODES.length]!;
}

/** Phím số 1/2/3 → góc camera phát lại; phím khác trả null. */
export function replayCameraModeForKey(code: string): ReplayCameraMode | null {
  switch (code) {
    case 'Digit1':
      return 'broadcast';
    case 'Digit2':
      return 'behind_goal';
    case 'Digit3':
      return 'follow_ball';
    default:
      return null;
  }
}

/** Độ cao tối thiểu của camera phát lại (m) để không xuống dưới mặt sân. */
export const REPLAY_CAM_MIN_Y = 1.0;
/** Lề an toàn quanh hộp lưới (lớn hơn biên độ rung lưới 0,35 m + near plane 0,5 m). */
export const NET_CAM_MARGIN = 1.2;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Kiểm tra điểm có lọt vào hộp lưới (kèm lề an toàn) của một trong hai khung thành không. */
export function isInsideGoalNet(pos: Vec3): boolean {
  const xAbs = Math.abs(pos.x);
  return (
    xAbs >= HALF_LENGTH - NET_CAM_MARGIN &&
    xAbs <= HALF_LENGTH + GOAL_DEPTH + NET_CAM_MARGIN &&
    Math.abs(pos.z) <= GOAL_WIDTH / 2 + NET_CAM_MARGIN &&
    pos.y < GOAL_HEIGHT + NET_CAM_MARGIN
  );
}

/** Giữ camera phát lại luôn trên mặt sân và ngoài lưới khung thành. */
export function clampReplayCamera(cam: CameraState): CameraState {
  let y = Math.max(REPLAY_CAM_MIN_Y, cam.pos.y);
  const pos: Vec3 = { x: cam.pos.x, y, z: cam.pos.z };
  if (isInsideGoalNet(pos)) {
    y = Math.max(y, GOAL_HEIGHT + NET_CAM_MARGIN);
  }
  return {
    pos: { x: pos.x, y, z: pos.z },
    look: { x: cam.look.x, y: Math.max(0.2, cam.look.y), z: cam.look.z },
  };
}

/** Camera phát lại: thấp, sát đường biên, lùi về phía đội tấn công một chút để thấy bóng bay vào. */
const REPLAY_HEIGHT = 4.5;
const REPLAY_BACK_Z = 15;
const REPLAY_BEHIND_X = 9;
const REPLAY_FOLLOW_RATE = 4;
const BROADCAST_HEIGHT = 11.5;
const BROADCAST_BACK_Z = 22;
const BROADCAST_X_LIMIT = HALF_LENGTH - 8;
const BEHIND_GOAL_BACK = 4.5;
const BEHIND_GOAL_HEIGHT = GOAL_HEIGHT + 2.2;

function replayCameraFor(
  look: Vec2,
  side: 1 | -1,
  mode: ReplayCameraMode,
  ballZ: number,
): CameraState {
  if (mode === 'broadcast') {
    const lx = clamp(look.x, -BROADCAST_X_LIMIT, BROADCAST_X_LIMIT);
    const lz = look.y * 0.7;
    return clampReplayCamera({
      look: { x: lx, y: 0.4, z: lz },
      pos: { x: lx, y: BROADCAST_HEIGHT, z: lz + BROADCAST_BACK_Z },
    });
  }
  if (mode === 'behind_goal') {
    return clampReplayCamera({
      look: { x: look.x, y: 0.6, z: look.y },
      pos: {
        x: side * (HALF_LENGTH + GOAL_DEPTH + BEHIND_GOAL_BACK),
        y: BEHIND_GOAL_HEIGHT,
        z: clamp(look.y * 0.35, -4, 4),
      },
    });
  }
  const height = clamp(REPLAY_HEIGHT + ballZ * 0.35, 3.2, 6.5);
  return clampReplayCamera({
    look: { x: look.x, y: 0.6, z: look.y },
    pos: { x: look.x - side * REPLAY_BEHIND_X, y: height, z: look.y + REPLAY_BACK_Z },
  });
}

/** Camera một khung hình sau; `cam = null` thì đặt thẳng vào bóng (khung đầu tiên). */
export function replayCamera(
  cam: CameraState | null,
  ball: Vec2,
  side: 1 | -1,
  dt: number,
  mode: ReplayCameraMode = DEFAULT_REPLAY_CAMERA,
  ballZ = 0,
): CameraState {
  if (!cam) return replayCameraFor(ball, side, mode, ballZ);
  const k = 1 - Math.exp(-REPLAY_FOLLOW_RATE * dt);
  return replayCameraFor(
    { x: cam.look.x + (ball.x - cam.look.x) * k, y: cam.look.z + (ball.y - cam.look.z) * k },
    side,
    mode,
    ballZ,
  );
}
