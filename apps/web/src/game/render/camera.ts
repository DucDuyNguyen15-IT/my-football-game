/**
 * Toạ độ & camera truyền hình cho trận 3D (ADR-0009), thuần (không Three.js) để test trong Node.
 * Quy ước thế giới 3D: x = sim x (dọc sân, sang phải màn hình), y = độ cao, z = sim y (hướng về
 * phía người xem). Camera đứng trên khán đài phía +z nhìn chéo xuống, nên mũi tên lên/xuống vẫn là
 * sim −y/+y như bản 2D.
 */
import { HALF_LENGTH, HALF_WIDTH, PENALTY_SPOT_DIST, restartAim, restartFacing } from '@pitch/sim';
import type { MatchState, PlayerState, RestartType, TeamSide, Vec2 } from '@pitch/sim';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function toWorld(p: Vec2, height = 0): Vec3 {
  return { x: p.x, y: height, z: p.y };
}

export interface CameraState {
  /** Vị trí camera. */
  pos: Vec3;
  /** Điểm camera nhìn vào (trên mặt cỏ). */
  look: Vec3;
}

/** Điểm nhìn không chạy quá chừng này (m) về hai đầu sân — vẫn thấy khung thành mà không lộ khoảng trống. */
export const CAMERA_X_LIMIT = HALF_LENGTH - 10;
const CAMERA_HEIGHT = 13;
/** Khoảng cách theo z từ điểm nhìn tới camera. */
const CAMERA_BACK = 26;
/** Điểm nhìn theo bóng sang ngang sân chỉ một phần, giữ cảm giác camera cố định trên khán đài. */
const LOOK_Z_FOLLOW = 0.7;
/** Tốc độ bám (1/s): càng lớn càng sát bóng. */
const FOLLOW_RATE = 3.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function cameraFor(look: Vec3): CameraState {
  return { look, pos: { x: look.x, y: CAMERA_HEIGHT, z: look.z + CAMERA_BACK } };
}

export function initialCamera(): CameraState {
  return cameraFor({ x: 0, y: 0, z: 0 });
}

/** Camera một khung hình sau: tiến dần (hàm mũ theo `dt`) tới điểm nhìn mong muốn theo bóng. */
export function followCamera(cam: CameraState, ball: Vec2, dt: number): CameraState {
  const targetX = clamp(ball.x, -CAMERA_X_LIMIT, CAMERA_X_LIMIT);
  const targetZ = ball.y * LOOK_Z_FOLLOW;
  const k = 1 - Math.exp(-FOLLOW_RATE * dt);
  return cameraFor({
    x: cam.look.x + (targetX - cam.look.x) * k,
    y: 0,
    z: cam.look.z + (targetZ - cam.look.z) * k,
  });
}

/** Tình huống cố định dùng góc sau lưng người đá (ném biên, giao bóng giữ góc truyền hình). */
const SET_PIECE_TYPES: ReadonlySet<RestartType> = new Set([
  'free_kick',
  'penalty',
  'corner',
  'goal_kick',
]);
/** Lùi đủ xa và đủ thấp để quả bóng nằm trong khung hình, trên thanh phím HUD (camera 38°). */
const SET_PIECE_BACK = 6.5;
const SET_PIECE_HEIGHT = 1.7;
/** Điểm nhìn phía trước bóng theo hướng ngắm (m), hơi cao để thấy khung thành. */
const SET_PIECE_AHEAD = 20;
const SET_PIECE_LOOK_Y = 1;

/**
 * Hướng ngắm khi nên dùng góc sau lưng: đội người chơi (`home`, như `HUMAN_TEAM` của sim) đang hưởng
 * đá phạt/phạt đền/phạt góc/phát bóng và không tự lái; ngược lại `null` (giữ góc truyền hình).
 */
export function setPieceAim(
  state: Pick<MatchState, 'restart' | 'half' | 'autopilot'>,
  team: TeamSide = 'home',
): { spot: Vec2; aim: Vec2; type: RestartType } | null {
  const r = state.restart;
  if (!r) return null;
  // Phạt đền (cả đội khách và loạt luân lưu): luôn góc truyền hình sau người sút, hướng cố định về khung.
  if (r.type === 'penalty')
    return { spot: r.spot, aim: restartFacing(r, state.half), type: r.type };
  if (r.team !== team || state.autopilot || !SET_PIECE_TYPES.has(r.type)) return null;
  return { spot: r.spot, aim: restartAim(r, state.half), type: r.type };
}

/** Góc ăn mừng (F17): trước mặt chếch về phía khán đài máy quay, ngang ngực (m). */
const CELEBRATE_AHEAD = 3.5;
const CELEBRATE_SIDE = 6;
const CELEBRATE_HEIGHT = 2;

/**
 * Góc cận người ghi bàn lúc ăn mừng. `side` = phía khán đài của người xem (+1 đội nhà, −1 khách); sát
 * biên phía đó thì quay từ phía đối diện. Máy luôn đứng trong sân để không chui vào lưới / biển quảng cáo.
 */
export function celebrationCamera(p: Vec2, facing: Vec2, side: 1 | -1): CameraState {
  const s = side * p.y > HALF_WIDTH - CELEBRATE_SIDE ? -side : side;
  return {
    pos: {
      x: clamp(p.x + facing.x * CELEBRATE_AHEAD, 1 - HALF_LENGTH, HALF_LENGTH - 1),
      y: CELEBRATE_HEIGHT,
      z: p.y + s * CELEBRATE_SIDE,
    },
    look: { x: p.x, y: 1.1, z: p.y },
  };
}

/** Phạt đền kiểu truyền hình: lùi sau người sút, cao, lệch một bên để thân người sút không che thủ môn. */
const PEN_BACK = 8;
const PEN_HEIGHT = 3.2;
const PEN_SIDE = 1.8;
/** Điểm nhìn: vạch gôn (cách chấm PENALTY_SPOT_DIST), cao ngang thân thủ môn. */
const PEN_AHEAD = PENALTY_SPOT_DIST;
const PEN_LOOK_Y = 0.6;
/** Cầu thủ cách đoạn camera→khung dưới chừng này (m) bị ẩn. */
export const PEN_BLOCK_RADIUS = 1.5;

export function penaltyCamera(spot: Vec2, aim: Vec2): CameraState {
  // Lệch về phía +z (phía khán đài camera trận) cho mọi hướng sân.
  const side = aim.x >= 0 ? 1 : -1;
  const px = -aim.y * side;
  const pz = aim.x * side;
  return {
    pos: {
      x: spot.x - aim.x * PEN_BACK + px * PEN_SIDE,
      y: PEN_HEIGHT,
      z: spot.y - aim.y * PEN_BACK + pz * PEN_SIDE,
    },
    look: { x: spot.x + aim.x * PEN_AHEAD, y: PEN_LOOK_Y, z: spot.y + aim.y * PEN_AHEAD },
  };
}

/** Cầu thủ chắn tầm nhìn camera phạt đền → khung (trừ người sút và thủ môn). Dùng để ẩn ở render. */
export function penaltyBlockers(
  cam: CameraState,
  players: readonly Pick<PlayerState, 'id' | 'pos' | 'position'>[],
  takerId: string | undefined,
): Set<string> {
  const ax = cam.pos.x;
  const az = cam.pos.z;
  const dx = cam.look.x - ax;
  const dz = cam.look.z - az;
  const len2 = dx * dx + dz * dz || 1;
  const out = new Set<string>();
  for (const p of players) {
    if (p.id === takerId || p.position === 'GK') continue;
    const t = clamp(((p.pos.x - ax) * dx + (p.pos.y - az) * dz) / len2, 0, 1);
    if (Math.hypot(p.pos.x - (ax + dx * t), p.pos.y - (az + dz * t)) < PEN_BLOCK_RADIUS)
      out.add(p.id);
  }
  return out;
}

/** Camera sau bóng ngược hướng ngắm, ngang tầm người, nhìn theo hướng ngắm. */
export function setPieceCamera(spot: Vec2, aim: Vec2, type?: RestartType): CameraState {
  if (type === 'penalty') return penaltyCamera(spot, aim);
  return {
    pos: {
      x: spot.x - aim.x * SET_PIECE_BACK,
      y: SET_PIECE_HEIGHT,
      z: spot.y - aim.y * SET_PIECE_BACK,
    },
    look: {
      x: spot.x + aim.x * SET_PIECE_AHEAD,
      y: SET_PIECE_LOOK_Y,
      z: spot.y + aim.y * SET_PIECE_AHEAD,
    },
  };
}

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/**
 * Quay camera 180° quanh trục đứng qua điểm nhìn: đội khách (PvP) nhìn cùng chỗ nhưng từ phía
 * khán đài đối diện, sân nhà của mình ở dưới màn hình.
 */
export function flipCamera(cam: CameraState): CameraState {
  return {
    pos: { x: 2 * cam.look.x - cam.pos.x, y: cam.pos.y, z: 2 * cam.look.z - cam.pos.z },
    look: cam.look,
  };
}

/** Trộn hai góc máy, `t` 0 → `a`, 1 → `b` (có làm mượt hai đầu). */
export function blendCamera(a: CameraState, b: CameraState, t: number): CameraState {
  // Hai đầu trả đúng camera gốc (lerp a + (b − a)·1 lệch số thực).
  if (t <= 0) return a;
  if (t >= 1) return b;
  const s = t * t * (3 - 2 * t);
  return { pos: lerp3(a.pos, b.pos, s), look: lerp3(a.look, b.look, s) };
}
