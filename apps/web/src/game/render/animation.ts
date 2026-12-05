/**
 * Chọn hoạt ảnh cầu thủ từ `MatchState` (task 5.18d), thuần (không Three.js). Chỉ đọc state:
 * - `locomotionFor`: clip lặp theo vận tốc so với hướng mặt (đứng / chạy / lùi / ngang).
 * - `animationEvents`: clip một lần khi có sự kiện giữa 2 tick (chuyền, sút, xoạc, ngã, vấp, bắt bóng…).
 * - `diveClip`: thủ môn đang lao người cản phá.
 * - `heldBall`: ai đang cầm bóng bằng tay (thủ môn trong vòng cấm, người chờ ném biên).
 * Tên clip khớp `CLIPS` trong `scripts/build-player-model.mjs`.
 */
import {
  DRIBBLE_OFFSET,
  isKeeperHandling,
  kickFoot,
  type KickFoot,
  RESTART_SETTLE_DIST,
  type MatchState,
  type PlayerState,
} from '@pitch/sim';

export type ClipName =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'jog_back'
  | 'strafe_left'
  | 'strafe_right'
  | 'pass'
  | 'shot'
  | 'penalty'
  | 'header'
  | 'scissor'
  | 'tackle'
  | 'trip'
  | 'stumble'
  | 'fallen'
  | 'get_up'
  | 'throw_in'
  | 'gk_idle'
  | 'gk_sidestep'
  | 'gk_scoop'
  | 'gk_catch_low'
  | 'gk_catch'
  | 'gk_catch_high'
  | 'gk_block_left'
  | 'gk_block_right'
  | 'gk_miss'
  | 'gk_dive_left'
  | 'gk_dive_right'
  | 'gk_dive_high_left'
  | 'gk_dive_high_right'
  | 'gk_block_alt_left'
  | 'gk_block_alt_right'
  | 'gk_catch_leap'
  | 'header_alt'
  | 'pass_alt'
  | 'gk_throw'
  | 'gk_kick'
  | `${FootedClip}_l`;

/**
 * Clip đá bóng có bản chân trái `<tên>_l` (lật gương lúc `pnpm assets`); `<tên>` là chân phải.
 * Khớp `FOOTED` trong `scripts/build-player-model.mjs`.
 */
export const FOOTED_CLIPS = [
  'pass',
  'shot',
  'penalty',
  'header',
  'scissor',
  'tackle',
  'gk_kick',
  'pass_alt',
] as const;
export type FootedClip = (typeof FOOTED_CLIPS)[number];

/** Bản clip theo chân đá. */
export const withFoot = (clip: FootedClip, foot: KickFoot): ClipName =>
  foot === 'left' ? `${clip}_l` : clip;

/** Tên clip gốc (bỏ đuôi chân trái) — để tra cấu hình chung của hai bản. */
export const baseClip = (clip: ClipName): ClipName =>
  clip.endsWith('_l') ? (clip.slice(0, -2) as ClipName) : clip;

/**
 * Tốc độ bước (m/s) của clip di chuyển: phát nhanh/chậm theo tốc độ để chân không trượt. Mặc định
 * cho file cũ; `pnpm assets` đo lại từ clip và ghi vào GLB (`ClipSpeeds`).
 */
export const JOG_CLIP_SPEED = 2.5;
const DEFAULT_SPEEDS = { jog: JOG_CLIP_SPEED, jog_back: 2.3, strafe_left: 2.6, strafe_right: 2.6 };
export type ClipSpeeds = Partial<Record<ClipName, number>>;
/** Chậm hơn mức này (m/s) thì coi như đứng. */
const IDLE_SPEED = 0.4;
/** Đang đứng thì phải nhanh hơn mức này mới chạy: thủ môn nhích 0,2–0,5 m/s lật idle↔jog liên tục (C5 G1). */
const IDLE_EXIT_SPEED = 0.6;
/** Vùng đệm quanh ranh giới hướng ±0,5 (tới / ngang / lùi) để chạy chéo không lật clip qua lại. */
const DIR_MARGIN = 0.15;
const FORWARD = new Set<ClipName | undefined>(['walk', 'jog', 'run']);
const SIDEWAYS = new Set<ClipName | undefined>(['strafe_left', 'strafe_right']);
/** Vùng đệm hướng cho clip đang phát: giữ nhóm của mình (âm), khó vào nhóm khác (dương), đứng yên thì 0. */
const dirBias = (current: ClipName | undefined, own: ReadonlySet<ClipName | undefined>): number =>
  own.has(current)
    ? -DIR_MARGIN
    : FORWARD.has(current) || SIDEWAYS.has(current) || current === 'jog_back'
      ? DIR_MARGIN
      : 0;
const BACK = new Set<ClipName | undefined>(['jog_back']);
/** Chậm hơn mức này thì đi bộ (khi có clip `walk`). */
export const WALK_MAX_SPEED = 2.2;
/**
 * Từ mức này trở lên dùng clip `run` (khi có): chạy thường 4,5–6,5 m/s, nước rút ×1,35 — clip `jog`
 * (2,5 m/s) phát nhanh gấp đôi trông giật.
 */
export const RUN_MIN_SPEED = 4;
/** Vùng đệm (m/s) quanh ngưỡng đổi clip để tốc độ dao động nhẹ không làm nhảy qua lại. */
const SWITCH_MARGIN = 0.3;
/** Thiếu clip `run`: từ mức này (nước rút) bắt đầu cúi người về trước. */
export const SPRINT_LEAN_MIN_SPEED = 6.2;
/** Thiếu clip `run`: cúi người về trước tối đa chừng này (rad) khi chạy nhanh. */
const MAX_SPRINT_LEAN = 0.3;
/** Thủ môn chạy nhanh hơn mức này sau cú sút đối phương = đang lao người. */
const DIVE_MIN_SPEED = 4;
/** Bóng cao hơn mức này (m) lúc chạm = đánh đầu. */
const HEADER_MIN_Z = 1.2;

export interface Locomotion {
  clip: ClipName;
  timeScale: number;
  /** Góc cúi người thêm (rad, cộng vào xương Spine) — chỉ dùng khi thiếu clip chạy nhanh. */
  lean: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const speedOf = (p: PlayerState) => Math.hypot(p.vel.x, p.vel.y);

/**
 * Bên trái nhân vật theo toạ độ sim. Thế giới 3D: z = sim y, camera nhìn từ +z; model quay +Z cục bộ
 * về hướng mặt nên trái (+X cục bộ) là (f.y, −f.x).
 */
const leftOf = (f: { x: number; y: number }) => ({ x: f.y, y: -f.x });

/**
 * `speeds`: tốc độ bước của clip có trong model; clip `walk`/`run` chỉ dùng khi có mặt ở đây.
 * `current`: clip lặp đang phát, để giữ nguyên trong vùng đệm quanh ngưỡng.
 */
export function locomotionFor(
  p: PlayerState,
  speeds: ClipSpeeds = {},
  current?: ClipName,
): Locomotion {
  const speed = speedOf(p);
  const idle = current === 'idle' || current === 'gk_idle';
  if (speed < (idle ? IDLE_EXIT_SPEED : IDLE_SPEED)) {
    return { clip: p.position === 'GK' ? 'gk_idle' : 'idle', timeScale: 1, lean: 0 };
  }
  const at = (clip: ClipName, lo: number, hi: number, lean = 0): Locomotion => {
    const clipSpeed = speeds[clip] ?? DEFAULT_SPEEDS[clip as keyof typeof DEFAULT_SPEEDS] ?? 1;
    return { clip, timeScale: clamp(speed / clipSpeed, lo, hi), lean };
  };
  const dx = p.vel.x / speed;
  const dy = p.vel.y / speed;
  const forward = dx * p.facing.x + dy * p.facing.y;
  const left = leftOf(p.facing);
  if (forward >= 0.5 + dirBias(current, FORWARD)) {
    const walkMax = WALK_MAX_SPEED + (current === 'walk' ? SWITCH_MARGIN : -SWITCH_MARGIN);
    const runMin = RUN_MIN_SPEED + (current === 'run' ? -SWITCH_MARGIN : SWITCH_MARGIN);
    if (speed < walkMax && speeds.walk) return at('walk', 0.5, 2);
    if (speed >= runMin && speeds.run) return at('run', 0.6, 1.8);
    const lean = MAX_SPRINT_LEAN * clamp((speed - SPRINT_LEAN_MIN_SPEED + 1) / 3, 0, 1);
    return at('jog', 0.6, 2.6, lean);
  }
  const backMax = -0.5 - dirBias(current, BACK);
  if (forward <= backMax) return at('jog_back', 0.6, 2);
  return at(dx * left.x + dy * left.y > 0 ? 'strafe_left' : 'strafe_right', 0.6, 2);
}

/** Thủ môn đang lao người sau cú sút của đối phương: clip lao sang trái/phải nhân vật, null nếu không. */
export function diveClip(
  p: PlayerState,
  state: Pick<MatchState, 'ballOwnerId' | 'lastShot' | 'ball'>,
): ClipName | null {
  const shot = state.lastShot;
  if (p.position !== 'GK' || state.ballOwnerId !== null || !shot || shot.team === p.team) {
    return null;
  }
  if (speedOf(p) < DIVE_MIN_SPEED) return null;
  const left = leftOf(p.facing);
  return sideSave(p.vel.x * left.x + p.vel.y * left.y > 0, state.ball.z);
}

/** Bóng thấp hơn mức này (m) thì thủ môn đổ người sát cỏ (body block) thay vì bay người. */
const LOW_SAVE_Z = 0.4;

/** Bóng cao hơn mức này (m) thì bay người vươn cao (đẩy bóng qua xà). */
const HIGH_SAVE_Z = 1.6;

/**
 * Cản phá sang một bên: bóng sệt thì đổ người sát cỏ, bóng nảy cao thì bay người, bóng sát xà thì
 * bay người vươn cao.
 */
const sideSave = (toLeft: boolean, ballZ: number): ClipName => {
  const side = toLeft ? 'left' : 'right';
  if (ballZ < LOW_SAVE_Z) return `gk_block_${side}`;
  return ballZ > HIGH_SAVE_Z ? `gk_dive_high_${side}` : `gk_dive_${side}`;
};

/**
 * Bắt bóng theo độ cao bóng lúc bắt (m): ngưỡng nằm giữa độ cao hai tay khép của các clip
 * (xúc 0,3 · thấp 0,8 · ngực 1,3 · cao 2,3 m, đo lúc `pnpm assets`).
 */
export function catchClip(z: number): ClipName {
  if (z < 0.5) return 'gk_scoop';
  if (z < 1.05) return 'gk_catch_low';
  if (z < 1.75) return 'gk_catch';
  return 'gk_catch_high';
}

/** Bóng bổng không phải cú sút, cao hơn mức này (m) lúc thủ môn bắt: bật nhảy bắt. */
const LEAP_CATCH_Z = 1.6;
/** Bóng bay cao hơn mức này (m) mà thủ môn ôm được (tạt, chuyền bổng) cũng phát clip bắt bóng. */
const AERIAL_CATCH_Z = 0.5;
/** Thủng lưới mà bóng qua vạch cao hơn mức này (m) và thủ môn ở gần thì với tay hụt. */
const MISS_MIN_Z = 1.5;
/** Thủ môn cách bóng (theo phương ngang) không quá chừng này (m) lúc thủng lưới thì mới với hụt. */
const MISS_REACH = 3;

/** Bóng lệch khỏi tâm thủ môn ít hơn chừng này (m, theo phương ngang người) thì đỡ bằng thân. */
const PARRY_BODY_SIDE = 0.35;

/** Bóng bị chạm: đổi hướng quá ~25° hoặc mất quá 30% tốc độ. */
function deflected(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const la = Math.hypot(a.x, a.y);
  const lb = Math.hypot(b.x, b.y);
  if (la < 1e-6) return false;
  if (lb < la * 0.7) return true;
  return (a.x * b.x + a.y * b.y) / (la * lb) < 0.9;
}

export interface ClipEvent {
  playerId: string;
  clip: ClipName;
}

/**
 * Cầu thủ vừa bắt bóng tự do và bắt đầu đỡ bóng mượt (`MatchState.firstTouch`): chân đỡ và độ cao
 * bóng lúc chạm (m; > 0.5 → đỡ bằng đùi/ngực, thấp hơn → má trong). Chưa có clip: render xử lý sau.
 */
export interface ReceiveEvent {
  playerId: string;
  clip: 'receive';
  foot: KickFoot;
  z: number;
}

export type AnimEvent = ClipEvent | ReceiveEvent;

/** Clip chạm bóng của người vừa rời bóng (`kicker`), theo loại tình huống và chân đá (như sim chọn). */
function kickClip(prev: MatchState, curr: MatchState, kicker: string): ClipName {
  const restart = prev.restart?.takerId === kicker ? prev.restart.type : null;
  const p = prev.players.find((x) => x.id === kicker);
  if (restart === 'throw_in') return 'throw_in';
  const foot = p ? kickFoot(p, prev.ball.pos, curr.ball.vel) : 'right';
  if (restart === 'penalty') return withFoot('penalty', foot);
  if (restart === 'goal_kick' && p?.position === 'GK') return withFoot('gk_kick', foot);
  if (prev.ball.z > HEADER_MIN_Z) return withFoot('header', foot);
  if (curr.lastShot?.tick === curr.tick) return withFoot('shot', foot);
  return withFoot('pass', foot);
}

/** Chân thuận (thủ môn phát bóng từ tay); hai chân hoặc không có = chân phải. */
const preferredFoot = (p: PlayerState | undefined): KickFoot =>
  p?.foot === 'left' ? 'left' : 'right';

export function animationEvents(prev: MatchState, curr: MatchState): AnimEvent[] {
  const events: AnimEvent[] = [];

  // Rời bóng: sim khoá người vừa chuyền/sút bằng `kickLock` mới.
  const lock = curr.kickLock;
  const newLock =
    lock !== null &&
    (prev.kickLock?.playerId !== lock.playerId || prev.kickLock.untilTick !== lock.untilTick);
  if (lock && newLock && curr.ballOwnerId === null) {
    const kicker = lock.playerId;
    // Thủ môn lấy đà xong: clip đã phát từ lúc bắt đầu lấy đà.
    const windupDone = prev.windup?.playerId === kicker;
    if (!windupDone && (prev.ballOwnerId === kicker || prev.restart?.takerId === kicker)) {
      events.push({ playerId: kicker, clip: kickClip(prev, curr, kicker) });
    } else if (lock.touch === 'scissor') {
      const p = prev.players.find((x) => x.id === kicker);
      const foot = p ? kickFoot(p, prev.ball.pos, curr.ball.vel) : 'right';
      events.push({ playerId: kicker, clip: withFoot('scissor', foot) });
    } else if (lock.touch === 'header') {
      events.push({ playerId: kicker, clip: 'header' });
    }
  }

  // Bắt bóng tự do: bắt đầu đỡ bóng mượt.
  const ft = curr.firstTouch;
  if (ft && ft.startTick !== prev.firstTouch?.startTick && curr.ballOwnerId === ft.playerId) {
    events.push({ playerId: ft.playerId, clip: 'receive', foot: ft.foot, z: ft.height });
  }

  // Thủ môn bắt đầu lấy đà ném / phát bóng (sim nhả bóng sau KEEPER_WINDUP_TICKS).
  const w = curr.windup;
  if (w && (prev.windup?.playerId !== w.playerId || prev.windup.releaseTick !== w.releaseTick)) {
    const keeper = curr.players.find((p) => p.id === w.playerId);
    const clip = w.style === 'throw' ? 'gk_throw' : withFoot('gk_kick', preferredFoot(keeper));
    events.push({ playerId: w.playerId, clip });
  }

  // Xoạc (A): người xoạc nằm trượt; trúng bóng thì người bị xoạc ngã hoặc vấp.
  const tackle = curr.lastTackle;
  if (tackle && tackle.tick === curr.tick && tackle.tick !== prev.lastTackle?.tick) {
    const tackler = prev.players.find((p) => p.id === tackle.tacklerId);
    // Chân xoạc: bóng lệch bên nào so với hướng lao thì chân bên đó.
    const foot = tackler ? kickFoot(tackler, prev.ball.pos, tackler.facing) : 'right';
    events.push({ playerId: tackle.tacklerId, clip: withFoot('tackle', foot) });
    if (tackle.victimId !== null && tackle.victimReaction !== null) {
      const clip = tackle.victimReaction === 'fall' ? 'trip' : 'stumble';
      events.push({ playerId: tackle.victimId, clip });
    }
  }

  // Bị phạm lỗi: đang dẫn bóng thì trận dừng và đội mình được đá phạt / phạt đền.
  const r = curr.restart;
  const owner = prev.ballOwnerId;
  if (
    prev.phase === 'play' &&
    r &&
    (r.type === 'free_kick' || r.type === 'penalty') &&
    owner !== null &&
    prev.players.find((p) => p.id === owner)?.team === r.team &&
    !events.some((e) => e.playerId === owner)
  ) {
    events.push({ playerId: owner, clip: 'trip' });
  }

  // Thủ môn bắt dính cú sút của đối phương, hoặc ôm bóng bổng (tạt, chuyền dài): clip theo độ cao.
  const catcher = curr.ballOwnerId;
  const keeper = catcher === null ? undefined : curr.players.find((p) => p.id === catcher);
  if (
    keeper?.position === 'GK' &&
    prev.ballOwnerId === null &&
    ((prev.lastShot !== null && prev.lastShot.team !== keeper.team) ||
      (prev.ball.z > AERIAL_CATCH_Z && isKeeperHandling(keeper, curr.half, curr.backPass)))
  ) {
    // Băng ra bắt bóng bổng (tạt, chuyền dài) cao quá đầu: bật nhảy bắt.
    const leap = prev.lastShot === null && prev.ball.z > LEAP_CATCH_Z;
    events.push({ playerId: keeper.id, clip: leap ? 'gk_catch_leap' : catchClip(prev.ball.z) });
  }

  // Thủng lưới bóng cao trong tầm với: thủ môn nhảy với hụt.
  for (const team of ['home', 'away'] as const) {
    if (curr.score[team] <= prev.score[team]) continue;
    const gk = prev.players.find((p) => p.position === 'GK' && p.team !== team);
    const b = prev.ball;
    if (gk && b.z > MISS_MIN_Z && Math.hypot(b.pos.x - gk.pos.x, b.pos.y - gk.pos.y) < MISS_REACH) {
      events.push({ playerId: gk.id, clip: 'gk_miss' });
    }
  }

  // Thủ môn đẩy bóng ra: sim khoá thủ môn, xoá cú sút và đổi hướng/giảm tốc bóng (bị sút qua người
  // thì bóng giữ nguyên đường bay). Bay người về phía bóng, bóng sát người thì đỡ bằng thân.
  const parrier = lock && newLock ? curr.players.find((p) => p.id === lock.playerId) : undefined;
  if (
    parrier?.position === 'GK' &&
    curr.ballOwnerId === null &&
    prev.lastShot !== null &&
    prev.lastShot.team !== parrier.team &&
    curr.lastShot === null &&
    deflected(prev.ball.vel, curr.ball.vel)
  ) {
    const left = leftOf(parrier.facing);
    const side =
      (curr.ball.pos.x - parrier.pos.x) * left.x + (curr.ball.pos.y - parrier.pos.y) * left.y;
    const clip =
      Math.abs(side) < PARRY_BODY_SIDE ? catchClip(prev.ball.z) : sideSave(side > 0, prev.ball.z);
    events.push({ playerId: parrier.id, clip });
  }
  return events;
}

/** Người ném biên cách điểm ném không quá chừng này (m) thì đã cầm bóng lên. */
const THROW_IN_GRAB_DIST = DRIBBLE_OFFSET + RESTART_SETTLE_DIST;

/** Người cầm bóng bằng tay: `throw_in` = giơ qua đầu chờ ném, `keeper` = thủ môn ôm bóng. */
export interface HeldBall {
  playerId: string;
  grip: 'throw_in' | 'keeper';
}

/**
 * Bóng đang nằm trong tay ai (sim vẫn đặt bóng ở chân người giữ, renderer vẽ lại vào tay): người
 * chờ ném biên, hoặc thủ môn giữ bóng trong vòng cấm nhà. Null nếu không ai cầm.
 */
export function heldBall(state: MatchState): HeldBall | null {
  const r = state.restart;
  if (r?.type === 'throw_in') {
    // Người ném còn đang đi tới chỗ ném thì bóng vẫn nằm ở vạch.
    const taker = state.players.find((p) => p.id === r.takerId);
    const near =
      taker && Math.hypot(taker.pos.x - r.spot.x, taker.pos.y - r.spot.y) <= THROW_IN_GRAB_DIST;
    // Đang lấy đà (lùi rồi chạy lại) thì bóng vẫn ở trên đầu; thân di chuyển, giữ tư thế cầm bóng.
    return near || r.throwRunUp ? { playerId: r.takerId, grip: 'throw_in' } : null;
  }
  const ownerId = state.ballOwnerId;
  const owner = ownerId === null ? undefined : state.players.find((p) => p.id === ownerId);
  if (owner && isKeeperHandling(owner, state.half, state.backPass))
    return { playerId: owner.id, grip: 'keeper' };
  return null;
}
