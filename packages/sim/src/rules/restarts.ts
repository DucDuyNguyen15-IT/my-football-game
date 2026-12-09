import { FORMATION_LINES, type Foot, type Formation, type SquadSlot } from '@pitch/shared';
import type { PassKind } from '../actions/pass';
import { attackSign } from '../actions/shoot';
import { add, dot, length, normalize, scale, sub, vec2, ZERO, type Vec2 } from '../math/vec2';
import {
  CENTER_CIRCLE_RADIUS,
  HALF_LENGTH,
  HALF_WIDTH,
  isInPenaltyArea,
  isInsidePitch,
  PENALTY_AREA_DEPTH,
} from '../pitch';
import type { PlayerState, Restart, RestartType, TeamSide } from '../types';
import { buildWall } from './wall';
import { TICK_RATE } from '../tick';
import { RESTART_GRACE_TICKS } from './clock';
import { DRIBBLE_OFFSET } from './possession';

/*
 * Bóng chết (PRD §5, đơn giản hoá): bóng ra ngoài → ném biên / phạt góc / phát bóng, bàn thắng →
 * giao bóng. Bóng và mọi cầu thủ được đặt thẳng vào chỗ ngay lúc bóng chết (luật 2, 2026-11-15):
 * người thực hiện sau bóng, đối phương ngoài khoảng cách tối thiểu. Ai rời chỗ sau đó thì tự đi về;
 * mọi người vào vị trí rồi đội người mới bấm chuyền được, đội máy tự thực hiện sau RESTART_DELAY_TICKS.
 */

/** Đội máy tự thực hiện bóng chết sau chừng này tick (3 s). */
export const RESTART_DELAY_TICKS = RESTART_GRACE_TICKS;
/** Đối phương phải đứng cách bóng ít nhất chừng này mét khi đá phạt góc/phát bóng/ném biên. */
export const RESTART_CLEARANCE = 5;
/** Phát bóng: bóng đặt giữa sân theo chiều ngang, cách vạch cuối chừng này mét. */
export const GOAL_KICK_DIST = 5;
/** Ném biên sát góc: bóng đặt cách vạch cuối ít nhất chừng này mét. */
const THROW_IN_END_GAP = 1;
/** Đi về vị trí thực hiện lại bóng: cách chỗ cần đứng không quá chừng này (m) thì coi như đã tới. */
export const RESTART_SETTLE_DIST = 0.3;
/** Đi mãi chưa tới (bị chen) sau chừng này tick thì đặt luôn vào vị trí. */
export const RESTART_SETUP_MAX_TICKS = 8 * TICK_RATE;
/*
 * Từ tick bóng chết tới lúc người chơi nhìn thấy tình huống đã đặt xong (`Restart.readyTick`): phần
 * hiển thị giữ hình pha bóng chừng này tick rồi che màn chuyển cảnh, màn mở ra hết sau
 * RESTART_REVEAL_TICKS nữa. Sim tính sẵn mốc này (tất định, không chờ phần hiển thị báo lại); phần
 * hiển thị lấy thời gian giữ hình từ chính các hằng số này.
 */
/** Bóng ra biên: giữ hình 0,6 s (thấy bóng lăn qua vạch). */
export const OUT_HOLD_TICKS = Math.round(0.6 * TICK_RATE);
/*
 * Quãng dừng của sim (`MatchState.deadPause`) trước khi xếp tình huống: cầu thủ giữ chỗ / thả lỏng,
 * đồng hồ và input dừng, clip ngã / ăn mừng phát ở chỗ cũ rồi mới dời người về vị trí.
 */
/** Sau bàn thắng: 2 s (bóng rung lưới, phát lại bắt đầu ở cuối quãng này) rồi mới xếp giao bóng. */
export const GOAL_PAUSE_TICKS = 2 * TICK_RATE;
/** Sau phạm lỗi: 1 s (thấy cầu thủ ngã, còi, thẻ) rồi mới xếp đá phạt / phạt đền. */
export const FOUL_PAUSE_TICKS = TICK_RATE;
/** Luân lưu: xem kết quả lượt vừa sút 1 s rồi mới sang lượt kế. */
export const SHOOTOUT_HOLD_TICKS = TICK_RATE;
/** Màn che mở ra hết sau chừng này tick (~0,33 s) kể từ lúc che kín. */
export const RESTART_REVEAL_TICKS = 20;
/** Ném biên: bóng rời tay ở trên đầu, cao chừng này mét. */
export const THROW_IN_RELEASE_Z = 2;
/** Ném biên: lực nạp (0…1) từ ngưỡng này trở lên thì lấy đà trước khi ném; thấp hơn ném ngay. */
export const THROW_RUNUP_MIN_POWER = 0.5;
/** Pha lấy đà ném biên (0,8 s): lùi THROW_RUNUP_BACK m ở nửa đầu, chạy lại điểm ném ở nửa sau. */
export const THROW_RUNUP_TICKS = Math.round(0.8 * TICK_RATE);
export const THROW_RUNUP_BACK = 2;
/** Tốc độ ném ngang (m/s): lực 0 → [0], lực 1 → [1]. */
export const THROW_SPEED_RANGE = [9, 18] as const;
/** Phạt góc nhắm vào điểm giữa vòng cấm, cách vạch cuối chừng này mét. */
const CORNER_AIM_DEPTH = 7;
/** Phạt đền: thủ môn đội phòng ngự đứng giữa khung thành, cách vạch cuối chừng này mét. */
export const PENALTY_GK_DEPTH = 0.5;
/** Phạt đền: mọi người khác đứng ngoài vòng cấm, cách mép vòng cấm ít nhất chừng này mét. */
const PENALTY_WAIT_GAP = 1;

const other = (team: TeamSide): TeamSide => (team === 'home' ? 'away' : 'home');
const signOf = (v: number): 1 | -1 => (v < 0 ? -1 : 1);

/** Tình huống cần thực hiện, chưa chọn người đá. */
export interface RestartPlan {
  type: RestartType;
  team: TeamSide;
  spot: Vec2;
}

/**
 * Bóng qua hẳn vạch biên dọc → ném biên cho đội không chạm cuối; qua vạch cuối → phạt góc nếu
 * đội phòng ngự (chủ khung thành đó) chạm cuối, ngược lại phát bóng cho đội phòng ngự.
 */
export function decideRestart(
  out: { line: 'touch' | 'goal'; point: Vec2 },
  lastTouch: TeamSide,
  half: 1 | 2,
): RestartPlan {
  if (out.line === 'touch') {
    const maxX = HALF_LENGTH - THROW_IN_END_GAP;
    const x = Math.min(maxX, Math.max(-maxX, out.point.x));
    return {
      type: 'throw_in',
      team: other(lastTouch),
      spot: vec2(x, signOf(out.point.y) * HALF_WIDTH),
    };
  }
  const sx = signOf(out.point.x);
  // Đội tấn công về phía sx thì khung thành phía sx là của đối thủ họ.
  const defending: TeamSide = attackSign('home', half) === sx ? 'away' : 'home';
  if (lastTouch === defending) {
    const spot = vec2(sx * HALF_LENGTH, signOf(out.point.y) * HALF_WIDTH);
    return { type: 'corner', team: other(defending), spot };
  }
  return { type: 'goal_kick', team: defending, spot: vec2(sx * (HALF_LENGTH - GOAL_KICK_DIST), 0) };
}

/** Hướng người thực hiện quay mặt lúc đặt bóng (cũng là hướng chuyền mặc định). */
export function restartFacing(plan: RestartPlan, half: 1 | 2): Vec2 {
  const { spot } = plan;
  switch (plan.type) {
    case 'throw_in':
      return vec2(0, -signOf(spot.y));
    case 'corner':
      return normalize(sub(vec2(signOf(spot.x) * (HALF_LENGTH - CORNER_AIM_DEPTH), 0), spot));
    case 'goal_kick':
    case 'kickoff':
    case 'penalty':
      return vec2(attackSign(plan.team, half), 0);
    case 'free_kick': {
      const goal = vec2(attackSign(plan.team, half) * HALF_LENGTH, 0);
      const toGoal = sub(goal, spot);
      return length(toGoal) > 0 ? normalize(toGoal) : vec2(attackSign(plan.team, half), 0);
    }
  }
}

function chooseTaker(players: readonly PlayerState[], plan: RestartPlan): PlayerState {
  const team = players.filter((p) => p.team === plan.team);
  if (plan.type === 'goal_kick') {
    const gk = team.find((p) => p.position === 'GK');
    if (gk) return gk;
  }
  const outfield = team.filter((p) => p.position !== 'GK');
  const pool = outfield.length > 0 ? outfield : team;
  if (pool.length === 0) throw new Error(`Đội ${plan.team} không còn cầu thủ để thực hiện`);
  const dist = (p: PlayerState) => length(sub(p.pos, plan.spot));
  return pool.reduce((best, p) => (dist(p) < dist(best) ? p : best));
}

/** Tình huống sút/đá bóng bằng chân: người đá đứng lệch sang phía ngược chân đá. */
const FOOTED_RESTARTS: ReadonlySet<RestartType> = new Set([
  'free_kick',
  'corner',
  'goal_kick',
  'penalty',
]);
/** Người đá đứng lệch ngang khỏi đường bóng chừng này mét (chân đá ở ngay sau bóng). */
export const TAKER_SIDE_OFFSET = 0.3;

/**
 * Chân đá tình huống cố định. Hai chân: bóng ở nửa trái sân (nhìn về khung thành đối thủ, hướng
 * `goalSign`) thì đá như thuận trái, nửa phải (hoặc giữa) thì như thuận phải.
 * Bên phải hướng d nhìn từ sau lưng là (−d.y, d.x) (`setPieceAim.rightOf`), nên với d = (goalSign, 0)
 * bên phải là y cùng dấu goalSign.
 */
export function kickingFoot(
  foot: Foot | undefined,
  spot: Vec2,
  goalSign: 1 | -1,
): 'right' | 'left' {
  if (foot === 'left') return 'left';
  if (foot !== 'both') return 'right';
  return spot.y * goalSign < 0 ? 'left' : 'right';
}

/** Pha lấy đà phạt đền (1,6 s): người sút chạy từ PENALTY_STANDOFF tới bóng. */
export const PENALTY_RUNUP_TICKS = Math.round(1.6 * TICK_RATE);
/** Người sút phạt đền đứng lùi sau bóng chừng này mét để lấy đà. */
export const PENALTY_STANDOFF = 3.6;
/**
 * Hồ sơ chạy đà (F3): quãng đã chạy = W·t + (1−W)·t³ (t = 0..1). Đầu pha đi bộ (~0,6 m/s), cuối pha
 * chạy ~4,6 m/s (trên RUN_MIN_SPEED của phần hiển thị) nên chân chạm bóng khi đang chạy.
 */
const PENALTY_WALK_SHARE = 0.3;

/** Tiến độ pha lấy đà 0..1 ở `tick` (0 = vừa nhả D, 1 = bóng rời chân). */
function runUpT(run: NonNullable<Restart['penaltyRunUp']>, tick: number): number {
  return 1 - Math.min(1, Math.max(0, (run.releaseTick - tick) / PENALTY_RUNUP_TICKS));
}

/** Khoảng cách người sút phạt đền tới bóng ở `tick`: lùi xa lúc chờ, đi chậm rồi tăng tốc về sát bóng. */
function penaltyGap(restart: Restart, tick: number | undefined): number {
  const run = restart.penaltyRunUp;
  if (!run || tick === undefined) return PENALTY_STANDOFF;
  const t = runUpT(run, tick);
  const done = PENALTY_WALK_SHARE * t + (1 - PENALTY_WALK_SHARE) * t * t * t;
  return DRIBBLE_OFFSET + (PENALTY_STANDOFF - DRIBBLE_OFFSET) * (1 - done);
}

/** Tốc độ chạy đà phạt đền ở `tick` (m/s), đạo hàm của `penaltyGap`. */
export function penaltyRunUpSpeed(run: NonNullable<Restart['penaltyRunUp']>, tick: number): number {
  const t = runUpT(run, tick);
  const rate = PENALTY_WALK_SHARE + 3 * (1 - PENALTY_WALK_SHARE) * t * t;
  return ((PENALTY_STANDOFF - DRIBBLE_OFFSET) / (PENALTY_RUNUP_TICKS / TICK_RATE)) * rate;
}

/** Người ném biên lùi ra sau bao nhiêu mét ở `tick` (tam giác: 0 → BACK ở nửa đầu → 0 ở nửa sau). */
function throwBack(run: NonNullable<Restart['throwRunUp']>, tick: number): number {
  const t = Math.min(1, Math.max(0, (tick - run.startTick) / THROW_RUNUP_TICKS));
  return THROW_RUNUP_BACK * (1 - Math.abs(2 * t - 1));
}

/** Chỗ người đá đứng: sau bóng; tình huống đá bằng chân thì lệch sang phía ngược chân đá. */
function takerSpot(
  p: PlayerState,
  restart: Restart,
  facing: Vec2,
  goalSign: 1 | -1,
  tick?: number,
): Vec2 {
  const gap = restart.type === 'penalty' ? penaltyGap(restart, tick) : DRIBBLE_OFFSET;
  const behind = sub(restart.spot, scale(facing, gap));
  if (!FOOTED_RESTARTS.has(restart.type)) return behind;
  // Thuận phải đứng bên trái bóng và ngược lại.
  const side = kickingFoot(p.foot, restart.spot, goalSign) === 'right' ? -1 : 1;
  return add(behind, scale(vec2(-facing.y, facing.x), side * TAKER_SIDE_OFFSET));
}

/** Kẹp cầu thủ không vượt vạch giữa sân sang nửa đối thủ (bỏ vận tốc hướng ra ngoài). */
function keepOwnHalf(p: PlayerState, half: 1 | 2): PlayerState {
  const s = attackSign(p.team, half);
  if (p.pos.x * s <= 0) return p;
  return {
    ...p,
    pos: vec2(0, p.pos.y),
    vel: vec2(Math.min(0, p.vel.x * s) * s, p.vel.y),
  };
}

/**
 * Giữ tình huống trong lúc chờ: người thực hiện đứng yên sau bóng (hướng `aim` khác 0 thì xoay theo),
 * đối phương bị đẩy ra ngoài khoảng cách tối thiểu. Gọi mỗi tick khi bóng chết.
 */
export function holdRestart(
  players: readonly PlayerState[],
  restart: Restart,
  half: 1 | 2,
  aim: Vec2 = ZERO,
  /** Tick hiện tại: có thì người sút phạt đền đang lấy đà được đặt theo tiến độ chạy đà. */
  tick?: number,
): PlayerState[] {
  const clearance = restart.type === 'kickoff' ? CENTER_CIRCLE_RADIUS : RESTART_CLEARANCE;
  const goalSide = attackSign(restart.team, half);
  return players.map((p0) => {
    // Giao bóng: mọi người (cả người chơi điều khiển) phải ở phần sân nhà tới khi bóng được đá.
    const p = restart.type === 'kickoff' ? keepOwnHalf(p0, half) : p0;
    if (p.id === restart.takerId && restart.type === 'throw_in') {
      // Ném biên: xoay hướng ném thì đứng yên tại chỗ (vị trí theo hướng vào sân, không theo aim);
      // lấy đà thì lùi ngược hướng ném rồi chạy lại.
      const facing = length(aim) > 0 ? normalize(aim) : p.facing;
      const home = sub(restart.spot, scale(restartFacing(restart, half), DRIBBLE_OFFSET));
      const run = restart.throwRunUp;
      if (!run || tick === undefined) return { ...p, facing, pos: home, vel: ZERO };
      const half1 = tick - run.startTick < THROW_RUNUP_TICKS / 2;
      const speed = (2 * THROW_RUNUP_BACK) / (THROW_RUNUP_TICKS / TICK_RATE);
      return {
        ...p,
        facing,
        pos: sub(home, scale(run.dir, throwBack(run, tick))),
        vel: scale(run.dir, half1 ? -speed : speed),
      };
    }
    if (p.id === restart.takerId) {
      const facing = length(aim) > 0 ? normalize(aim) : p.facing;
      const pos = takerSpot(p, restart, facing, goalSide, tick);
      // Đang chạy đà: vận tốc thật để phần hiển thị chạy clip chạy thay vì trượt.
      const run = restart.penaltyRunUp;
      const vel =
        run && tick !== undefined && tick < run.releaseTick
          ? scale(facing, penaltyRunUpSpeed(run, tick))
          : ZERO;
      return { ...p, facing, pos, vel };
    }
    const slot = restart.wall?.[p.id];
    if (slot) return { ...p, pos: slot.pos, facing: slot.facing, vel: ZERO };
    if (restart.type === 'penalty') return holdPenalty(p, restart, goalSide);
    if (p.team === restart.team) return p;
    const d = sub(p.pos, restart.spot);
    const dist = length(d);
    if (dist >= clearance) return p;
    // Trùng điểm đặt bóng thì lùi về phía khung thành nhà mình. Bỏ phần vận tốc hướng vào bóng để
    // người đang đi trượt men theo vòng, không bị đẩy qua đẩy lại (giật).
    const radial = dist > 0 ? scale(d, 1 / dist) : vec2(-attackSign(p.team, half), 0);
    // Bóng sát vạch (ném biên gần góc): lùi ra ngoài sân thì lùi vào phía giữa sân thay vì thế.
    const dir = isInsidePitch(add(restart.spot, scale(radial, clearance)))
      ? radial
      : normalize(sub(ZERO, restart.spot));
    const inward = Math.min(0, dot(p.vel, dir));
    return {
      ...p,
      pos: add(restart.spot, scale(dir, clearance)),
      vel: sub(p.vel, scale(dir, inward)),
    };
  });
}

/**
 * Phạt đền: thủ môn đội phòng ngự đứng giữa khung thành, mọi người khác (cả hai đội) ra ngoài vòng
 * cấm — ngoài vòng cấm đã đủ xa chấm phạt đền.
 */
function holdPenalty(p: PlayerState, restart: Restart, goalSide: 1 | -1): PlayerState {
  if (p.team !== restart.team && p.position === 'GK') {
    return {
      ...p,
      pos: vec2(goalSide * (HALF_LENGTH - PENALTY_GK_DEPTH), 0),
      vel: ZERO,
      facing: vec2(-goalSide, 0),
    };
  }
  if (!isInPenaltyArea(p.pos, goalSide)) return p;
  return {
    ...p,
    pos: vec2(goalSide * (HALF_LENGTH - PENALTY_AREA_DEPTH - PENALTY_WAIT_GAP), p.pos.y),
  };
}

/** Chọn người thực hiện (chưa ai di chuyển). `holdTicks`: thời gian giữ hình trước khi che màn. */
export function createRestart(
  players: readonly PlayerState[],
  plan: RestartPlan,
  startTick: number,
  holdTicks = 0,
): Restart {
  const readyTick = startTick + holdTicks + RESTART_REVEAL_TICKS;
  return { ...plan, takerId: chooseTaker(players, plan).id, startTick, readyTick };
}

/**
 * Chọn người thực hiện (hoặc dùng `takerId` — lượt luân lưu), đặt ngay người đó sau bóng, dẹp đối
 * phương ra xa, phạt đền thì dẹp mọi người khỏi vòng cấm.
 */
export function setupRestart(
  players: readonly PlayerState[],
  plan: RestartPlan,
  half: 1 | 2,
  startTick: number,
  holdTicks = 0,
  takerId?: string,
): { players: PlayerState[]; restart: Restart } {
  const chosen = createRestart(players, plan, startTick, holdTicks);
  const wall = buildWall(players, plan, half);
  const restart = {
    ...(takerId === undefined ? chosen : { ...chosen, takerId }),
    ...(Object.keys(wall).length > 0 ? { wall } : {}),
  };
  return { players: holdRestart(players, restart, half, restartFacing(plan, half)), restart };
}

/**
 * Chỗ từng người còn phải đi tới trước khi thực hiện (người thực hiện ra sau bóng, đối phương ra
 * ngoài khoảng cách tối thiểu, phạt đền thì ra ngoài vòng cấm) — chỉ người còn cách chỗ đó quá
 * RESTART_SETTLE_DIST. Rỗng = mọi người đã vào vị trí, được thực hiện.
 */
export function restartTargets(
  players: readonly PlayerState[],
  restart: Restart,
  half: 1 | 2,
  aim: Vec2 = ZERO,
  tick?: number,
): Map<string, Vec2> {
  const held = holdRestart(players, restart, half, aim, tick);
  const targets = new Map<string, Vec2>();
  players.forEach((p, i) => {
    const to = held[i]!.pos;
    if (length(sub(to, p.pos)) > RESTART_SETTLE_DIST) targets.set(p.id, to);
  });
  return targets;
}

/** Toạ độ x của từng tuyến khi giao bóng, nhìn từ đội tấn công về +x. */
const KICKOFF_LINE_X = {
  GK: -HALF_LENGTH + 1.5,
  DF: -20,
  MF: -11,
  /** Tiền đạo đội giao bóng đứng sát bóng. */
  FW_KICKING: -1,
  /** Tiền đạo đội còn lại đứng ngoài vòng tròn giữa sân. */
  FW_DEFENDING: -(CENTER_CIRCLE_RADIUS + 1),
};

/** Rải đều n cầu thủ theo chiều ngang, chừa 20% mỗi bên biên. */
const spreadY = (i: number, n: number): number =>
  (-HALF_WIDTH + ((i + 1) * 2 * HALF_WIDTH) / (n + 1)) * 0.8;

/** Vị trí giao bóng theo sơ đồ, nhìn từ đội tấn công về +x. Ô P1…P6 xếp HV → TV → TĐ. */
export function kickoffLayout(formation: Formation, kicking: boolean): Map<SquadSlot, Vec2> {
  const [df, mf, fw] = FORMATION_LINES[formation];
  const lines = [
    { count: df, x: KICKOFF_LINE_X.DF },
    { count: mf, x: KICKOFF_LINE_X.MF },
    { count: fw, x: kicking ? KICKOFF_LINE_X.FW_KICKING : KICKOFF_LINE_X.FW_DEFENDING },
  ];
  const layout = new Map<SquadSlot, Vec2>([['GK', vec2(KICKOFF_LINE_X.GK, 0)]]);
  let slotNo = 1;
  for (const line of lines) {
    for (let i = 0; i < line.count; i++) {
      layout.set(`P${slotNo++}` as SquadSlot, vec2(line.x, spreadY(i, line.count)));
    }
  }
  return layout;
}

/**
 * Đưa cầu thủ về vị trí giao bóng theo sơ đồ, đứng yên, quay mặt về khung thành đối phương.
 * Đội tấn công về −x được xoay 180° (lật cả x và y) để hai đội đối xứng tâm. Giữ nguyên thể lực.
 */
export function kickoffPlayers(
  players: readonly PlayerState[],
  formations: Record<TeamSide, Formation>,
  kickingTeam: TeamSide,
  half: 1 | 2,
): PlayerState[] {
  const layouts = {
    home: kickoffLayout(formations.home, kickingTeam === 'home'),
    away: kickoffLayout(formations.away, kickingTeam === 'away'),
  };
  return players.map((p) => {
    const at = layouts[p.team].get(p.slot);
    if (!at) throw new Error(`Sơ đồ ${formations[p.team]} không có vị trí cho ô ${p.slot}`);
    const dir = attackSign(p.team, half);
    // 0 - v thay vì v * -1 để không sinh -0 (JSON ghi -0 thành 0, state khứ hồi sẽ khác).
    return {
      ...p,
      pos: dir === 1 ? at : vec2(0 - at.x, 0 - at.y),
      vel: ZERO,
      facing: vec2(dir, 0),
    };
  });
}

/** Đội máy đã chờ đủ lâu để tự thực hiện. */
export const cpuRestartDue = (restart: Restart, tick: number): boolean =>
  tick - restart.startTick >= RESTART_DELAY_TICKS;

/**
 * Cách đội máy chuyền khi thực hiện (tạm thời, AI ở task 5.7 có thể thay): giao bóng chuyền về sau,
 * phát bóng và phạt góc chuyền bổng, ném biên và đá phạt chuyền thấp theo hướng đang quay mặt.
 * Phạt đền không chuyền mà sút — `match.ts` xử lý riêng.
 */
export function cpuRestartKick(
  restart: Restart,
  taker: PlayerState,
): { kind: PassKind; dir: Vec2 } {
  switch (restart.type) {
    case 'kickoff':
      return { kind: 'ground', dir: vec2(0 - taker.facing.x, 0 - taker.facing.y) };
    case 'goal_kick':
    case 'corner':
      return { kind: 'lob', dir: taker.facing };
    case 'throw_in':
    case 'free_kick':
    case 'penalty':
      return { kind: 'ground', dir: taker.facing };
  }
}
