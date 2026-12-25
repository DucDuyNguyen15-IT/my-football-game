import {
  MatchTeamSetup,
  isStarterSlot,
  slotRole,
  type MatchPlayerSetup,
  type Position,
} from '@pitch/shared';
import { AI_PROFILES, type AiProfile } from './ai/difficulty';
import {
  AI_MIN_HOLD_TICKS,
  decideCarrier,
  decideRestartKick,
  type CarrierAction,
} from './ai/player';
import {
  asKicker,
  diveStep,
  diveTarget,
  keeperContact,
  keeperReach,
  penaltyGuess,
  resolveSave,
} from './ai/goalkeeper';
import { aiMove, arrive, goalSidePoint, planTeam, thinkTeam } from './ai/team';
import {
  choosePassTarget,
  passBall,
  PASS_ASSIST_ERROR_MULT,
  interceptPoint,
  passLeadPoint,
  passPower,
  passTravelTime,
  PASS_FULL_CHARGE_TICKS,
  type PassKind,
} from './actions/pass';
import { createMatchStats, trackStats } from './stats/matchStats';
import {
  aiSkillMove,
  SKILL_COOLDOWN_TICKS,
  SKILL_FAIL_AT,
  SKILL_FAIL_SPEED,
  SKILL_GRACE_TICKS,
  skillBall,
  skillBeatsTackle,
  skillProgress,
  skillStep,
  startSkill,
} from './actions/skill';
import { attackSign, finesseShot, shootBall, shotPower, shotTarget } from './actions/shoot';
import { CHEST_MAX_Z, headerKick, keeperClaim, tryHeader } from './actions/header';
import { kickFoot } from './actions/foot';
import { tryScissor } from './actions/volley';
import {
  isFromBehind,
  pokeBall,
  resolveStandTackle,
  resolveTackle,
  slideStep,
  slideTackle,
  TACKLE_RECOVERY_TICKS,
  VICTIM_FALL_TICKS,
  VICTIM_STUMBLE_TICKS,
  victimReaction,
} from './actions/tackle';
import {
  add,
  clampLength,
  dot,
  length,
  normalize,
  scale,
  sub,
  vec2,
  ZERO,
  type Vec2,
} from './math/vec2';
import { exitEvent, stepBall, type BallEvent } from './physics/ball';
import { HALF_LENGTH, PENALTY_AREA_DEPTH, PENALTY_AREA_WIDTH, PENALTY_SPOT_DIST } from './pitch';
import { separatePlayers, stepPlayer } from './physics/player';
import { nextFloat, type RngState, seedRng } from './rng';
import { TICK_DT } from './tick';
import { advanceClock, regulationTicks, RESTART_GRACE_TICKS } from './rules/clock';
import { indirectFreeKick, isKeeperHandling, judgeFoul } from './rules/fouls';
import {
  HALF_TIME_MAX_TICKS,
  KEEPER_HOLD_MAX_TICKS,
  SET_PIECE_MAX_TICKS,
  WHISTLE_PENALTY_WAIT_TICKS,
  WHISTLE_SET_PIECE_WAIT_TICKS,
  SET_PIECE_THREAT_DIST,
  WHISTLE_SHOT_WAIT_TICKS,
} from './rules/limits';
import {
  AIMED_RESTARTS,
  aimTarget,
  CONTACT_RESTARTS,
  kickWithContact,
  moveContact,
  movePenaltyAim,
  PENALTY_RUNUP_TICKS,
  penaltyShot,
  restartAim,
  restartContact,
  turnAim,
  clampThrowAim,
} from './rules/setPieceAim';
import { autoSubstitute } from './rules/substitution';
import {
  capTally,
  nextShooter,
  SHOOTOUT_KICK_TICKS,
  shooterFor,
  shootoutWinner,
} from './rules/shootout';
import {
  bodyBlock,
  chooseDefensiveSwitchTarget,
  chooseSwitchTarget,
  CONTROL_HEIGHT,
  DRIBBLE_OFFSET,
  isPullBack,
  startTouch,
  touchBall,
  dribbleBall,
  findCapturer,
  losesBallOnTurn,
} from './rules/possession';
import {
  cpuRestartDue,
  decideRestart,
  FOUL_PAUSE_TICKS,
  GOAL_PAUSE_TICKS,
  OUT_HOLD_TICKS,
  SHOOTOUT_HOLD_TICKS,
  holdRestart,
  RESTART_DELAY_TICKS,
  RESTART_SETTLE_DIST,
  RESTART_SETUP_MAX_TICKS,
  restartFacing,
  restartTargets,
  THROW_IN_RELEASE_Z,
  THROW_RUNUP_MIN_POWER,
  THROW_RUNUP_TICKS,
  THROW_SPEED_RANGE,
  kickoffPlayers,
  setupRestart,
  type RestartPlan,
} from './rules/restarts';
import {
  AI_STAND_TACKLE_COOLDOWN_TICKS,
  STAND_TACKLE_LUNGE,
  STAND_TACKLE_WINDUP_TICKS,
  standTackleReachFor,
  CONTAIN_DIST,
  controlRadiusAt,
  GK_REACH_HEIGHT,
  KEEPER_WINDUP_TICKS,
  keeperReactionTicks,
  keeperSaveChance,
  miscontrolChance,
  MISCONTROL_KEEP_VEL,
  MISCONTROL_SPEED_RANGE,
  CONTAIN_STEER_WEIGHT,
  PENALTY_ERROR_MULT,
  lobRangeFor,
  STAND_TACKLE_COOLDOWN_TICKS,
} from './stats/params';
import {
  NO_INPUT,
  type ActionDeadline,
  type BallState,
  type MatchSetup,
  type MatchState,
  type PassReceiver,
  type PlayerInput,
  type TeamInputs,
  type PlayerState,
  type Restart,
  type RestartType,
  type TeamSide,
  type Windup,
  type WindupKick,
} from './types';

const DEFAULT_HALF_LENGTH_SEC = 180;

const TEAMS: readonly TeamSide[] = ['home', 'away'];

/** Đội do người chơi điều khiển (mặc định chỉ đội nhà; PvP: cả hai). Không xét autopilot. */
const isHuman = (state: Pick<MatchState, 'humans'>, team: TeamSide): boolean =>
  state.humans.includes(team);

type Pressed = (team: TeamSide, b: Button) => boolean;

const noReceivers = (): MatchState['passReceiver'] => ({ home: null, away: null });
/** Mỗi cú đá mới thay hẳn người nhận cũ (kể cả của đội kia). */
const receiverOf = (team: TeamSide, r: PassReceiver | null): MatchState['passReceiver'] => ({
  ...noReceivers(),
  [team]: r,
});

const other = (team: TeamSide): TeamSide => (team === 'home' ? 'away' : 'home');

const restingBall = (pos: Vec2): BallState => ({ pos, vel: ZERO, z: 0, vz: 0 });
/** Luật chuyền về: cầu thủ (không phải thủ môn) cố ý đá/ném bóng đi → thủ môn đội đó không được bắt tay. */
const kickedBy = (p: PlayerState): TeamSide | null => (p.position === 'GK' ? null : p.team);

/**
 * Vai trên sân của người đá chính. Đội hình cho phép xếp thẻ sai vị trí (PRD §6.4, chỉ bị −15% chỉ
 * số), còn sim phân biệt thủ môn với cầu thủ ngoài sân theo `position` — nên thủ môn là người ở ô GK
 * dù thẻ gì, và thẻ thủ môn xếp ô ngoài sân đá theo vai của ô (không thành thủ môn thứ hai). Cầu thủ
 * ngoài sân xếp lệch tuyến giữ vị trí của thẻ (chỗ đứng đã theo ô).
 */
function pitchPosition(team: MatchTeamSetup, p: MatchPlayerSetup): Position {
  if (p.slot === 'GK') return 'GK';
  if (p.position !== 'GK') return p.position;
  return slotRole(team.formation, p.slot) ?? p.position;
}

function spawnTeam(team: MatchTeamSetup, side: TeamSide): PlayerState[] {
  return team.players
    .filter((p) => isStarterSlot(p.slot))
    .map((p): PlayerState => ({
      id: `${side}-${p.slot}`,
      team: side,
      slot: p.slot,
      position: pitchPosition(team, p),
      stats: p.stats,
      foot: p.foot ?? 'right',
      ...(p.weakFoot === undefined ? {} : { weakFoot: p.weakFoot }),
      ...(p.skillMoves === undefined ? {} : { skillMoves: p.skillMoves }),
      // Vị trí thật do kickoffPlayers đặt.
      pos: ZERO,
      vel: ZERO,
      facing: vec2(attackSign(side, 1), 0),
      stamina: 100,
    }));
}

const benchOf = (team: MatchTeamSetup): MatchPlayerSetup[] =>
  team.players.filter((p) => !isStarterSlot(p.slot));

/**
 * Cầu thủ ngoài sân của người chơi gần `point` nhất (dùng khi đội máy được hưởng bóng chết).
 * Hết cầu thủ ngoài sân (thẻ đỏ) thì lấy thủ môn.
 */
function nearestHuman(players: readonly PlayerState[], point: Vec2, side: TeamSide): string {
  const dist = (p: PlayerState) => length(sub(p.pos, point));
  const team = players.filter((p) => p.team === side);
  const outfield = team.filter((p) => p.position !== 'GK');
  const pool = outfield.length > 0 ? outfield : team;
  return pool.reduce((best, p) => (dist(p) < dist(best) ? p : best)).id;
}

/**
 * Đội hình lúc bóng chết (luật 2): mọi cầu thủ đứng thẳng vào điểm neo AI của mình quanh điểm đặt
 * bóng, quay mặt về bóng — không ai phải đi bộ về. Tắt AI (test cơ chế) thì ai ở đâu đứng yên đó.
 */
function restartShape(
  state: MatchState,
  players: readonly PlayerState[],
  plan: RestartPlan,
): PlayerState[] {
  if (!state.ai) return [...players];
  const anchorsOf = (team: TeamSide) =>
    planTeam({
      team,
      half: state.half,
      formation: state.formations[team],
      players,
      ball: restingBall(plan.spot),
      ballOwnerId: null,
      restartTeam: plan.team,
      aggression: aiProfile(state, team).aggression,
      controlledId: null,
    }).anchors;
  const anchors = { home: anchorsOf('home'), away: anchorsOf('away') };
  return players.map((p) => {
    const pos = anchors[p.team][p.id] ?? p.pos;
    const toBall = sub(plan.spot, pos);
    return { ...p, pos, vel: ZERO, facing: length(toBall) > 0 ? normalize(toBall) : p.facing };
  });
}

/**
 * Đặt bóng chết: tình huống → state ở phase `kickoff`/`dead_ball`. Mọi cầu thủ được đặt thẳng vào vị
 * trí ngay ở tick này (luật 2, không đi bộ về): người thực hiện sau bóng, đối phương ngoài khoảng
 * cách tối thiểu, phạt đền thì ra ngoài vòng cấm; phần hiển thị che màn rồi mới vẽ vị trí mới.
 * Giao bóng: `players` đã ở vị trí giao bóng. Luân lưu: chỉ người sút (`takerId`) và thủ môn đổi chỗ.
 * Đội người được hưởng thì người chơi cầm luôn người thực hiện.
 */
function enterDeadBall(
  state: MatchState,
  players: readonly PlayerState[],
  plan: RestartPlan,
  tick: number,
  /** Thời gian phần hiển thị giữ hình trước khi che màn (`Restart.readyTick`). */
  holdTicks: number,
  takerId?: string,
): MatchState {
  const shaped =
    plan.type === 'kickoff' || state.shootout ? players : restartShape(state, players, plan);
  // Người thực hiện chọn sau khi xếp đội hình: người có chỗ đứng gần bóng nhất, đội hình không bị hổng.
  const { players: placed, restart } = setupRestart(
    shaped,
    plan,
    state.half,
    tick,
    holdTicks,
    takerId,
  );
  const controlOf = (t: TeamSide) =>
    !isHuman(state, t)
      ? ''
      : plan.team === t
        ? restart.takerId
        : nearestHuman(placed, plan.spot, t);
  return {
    ...state,
    phase: plan.type === 'kickoff' ? 'kickoff' : 'dead_ball',
    ballDead: true,
    restart,
    players: placed,
    // Vị trí đã đổi hẳn: AI đội lập lại kế hoạch ở tick sau.
    ai: state.ai && { home: null, away: null },
    ball: restingBall(plan.spot),
    ballOwnerId: null,
    ownerSinceTick: tick,
    kickLock: null,
    lastShot: null,
    shotChargeTicks: { home: 0, away: 0 },
    passCharge: { home: null, away: null },
    aerialPending: { home: null, away: null },
    aerialSwitched: { home: false, away: false },
    firstTouch: null,
    skill: null,
    skillCooldown: {},
    tackleRecovery: {},
    standTackleCooldown: {},
    standTackle: {},
    windup: null,
    passReceiver: noReceivers(),
    backPass: null,
    restartToucher: null,
    controlledId: { home: controlOf('home'), away: controlOf('away') },
  };
}

/**
 * Bóng vừa hết sống (bàn thắng / phạm lỗi): chưa dời ai, chỉ hẹn `plan` tới tick `tick + pauseTicks`
 * (`stepPause`). Bóng đang giữ chân người thì buông, thủ môn đang ôm / lấy đà thì huỷ.
 */
function enterPause(
  state: MatchState,
  plan: RestartPlan,
  tick: number,
  pauseTicks: number,
  doubleTouch?: true,
): MatchState {
  return {
    ...state,
    deadPause: { endTick: tick + pauseTicks, plan, ...(doubleTouch && { doubleTouch }) },
    lastShot: null,
    shotChargeTicks: { home: 0, away: 0 },
    passCharge: { home: null, away: null },
    aerialPending: { home: null, away: null },
    firstTouch: null,
    windup: null,
    passReceiver: noReceivers(),
    restartToucher: null,
  };
}

/**
 * Một tick trong quãng dừng: input bị bỏ qua, cầu thủ phanh dần tại chỗ, bóng lăn nốt (không xét
 * ra biên / bàn thắng nữa). Hết quãng dừng thì xếp tình huống đã hẹn.
 */
function stepPause(state: MatchState, inputs: TeamInputs, tick: number): MatchState {
  const pause = state.deadPause!;
  if (tick >= pause.endTick) {
    const cleared = { ...state, tick, input: inputs, deadPause: null };
    const dead =
      pause.plan.type === 'kickoff'
        ? enterKickoff(cleared, pause.plan.team, tick)
        : enterDeadBall(cleared, cleared.players, pause.plan, tick, 0);
    return pause.doubleTouch && dead.restart
      ? { ...dead, restart: { ...dead.restart, doubleTouch: true } }
      : dead;
  }
  const owner = state.players.find((p) => p.id === state.ballOwnerId);
  const attackingPlusX: TeamSide = attackSign('home', state.half) === 1 ? 'home' : 'away';
  return {
    ...state,
    tick,
    input: inputs,
    players: separatePlayers(state.players.map((p) => stepPlayer(p, ZERO, false))),
    ball: owner ? dribbleBall(owner) : stepBall(state.ball, attackingPlusX).ball,
  };
}

/** Giao bóng ở giữa sân: mọi cầu thủ về vị trí giao bóng. */
function enterKickoff(
  state: MatchState,
  kickingTeam: TeamSide,
  tick: number,
  holdTicks = 0,
): MatchState {
  const players = kickoffPlayers(state.players, state.formations, kickingTeam, state.half);
  const plan: RestartPlan = { type: 'kickoff', team: kickingTeam, spot: ZERO };
  return enterDeadBall(state, players, plan, tick, holdTicks);
}

/** Tạo trận ở thời điểm giao bóng hiệp 1 (đội nhà giao bóng). Ném lỗi nếu đội hình không hợp lệ. */
export function createMatch(setup: MatchSetup): MatchState {
  const home = MatchTeamSetup.parse(setup.home);
  const away = MatchTeamSetup.parse(setup.away);
  const halfLengthSec = setup.halfLengthSec ?? DEFAULT_HALF_LENGTH_SEC;
  // Ngắn hơn nửa tick thì giờ chính thức làm tròn thành 0 tick: bù giờ chia cho 0, hiệp không hết.
  if (!Number.isFinite(halfLengthSec) || regulationTicks(halfLengthSec) < 1) {
    throw new RangeError(`halfLengthSec phải đủ dài cho ít nhất 1 tick, nhận ${halfLengthSec}`);
  }
  const kickoffTeam: TeamSide = 'home';
  const blank: MatchState = {
    tick: 0,
    half: 1,
    halfTick: 0,
    halfLengthSec,
    phase: 'kickoff',
    ballDead: true,
    restart: null,
    deadPause: null,
    lastTouchTeam: kickoffTeam,
    stoppage: { overrunTicks: 0, goals: 0 },
    addedMinutes: null,
    difficulty: setup.difficulty,
    rng: seedRng(setup.seed),
    score: { home: 0, away: 0 },
    shots: { home: 0, away: 0 },
    stats: createMatchStats(),
    lastShot: null,
    autopilot: setup.autopilot ?? false,
    humans: setup.humans ? TEAMS.filter((t) => setup.humans!.includes(t)) : ['home'],
    homeAi: setup.homeAi ?? 'teammate',
    formations: { home: home.formation, away: away.formation },
    kickoffTeam,
    ball: restingBall(ZERO),
    players: [...spawnTeam(home, 'home'), ...spawnTeam(away, 'away')],
    bookings: [],
    tackleRecovery: {},
    lastTackle: null,
    standTackleCooldown: {},
    standTackle: {},
    bench: { home: benchOf(home), away: benchOf(away) },
    subsUsed: { home: 0, away: 0 },
    substitutions: [],
    actionDeadline: { home: null, away: null },
    halfTimeEndTick: null,
    halfTimeReady: [],
    shotInFlight: null,
    setPieceThreat: null,
    shootout: null,
    ballOwnerId: null,
    ownerSinceTick: 0,
    dribbleTouch: null,
    skill: null,
    skillCooldown: {},
    kickLock: null,
    shotChargeTicks: { home: 0, away: 0 },
    passCharge: { home: null, away: null },
    aerialPending: { home: null, away: null },
    aerialSwitched: { home: false, away: false },
    firstTouch: null,
    controlledId: { home: '', away: '' },
    windup: null,
    passReceiver: noReceivers(),
    backPass: null,
    restartToucher: null,
    input: { home: NO_INPUT, away: NO_INPUT },
    ai: { home: null, away: null },
  };
  return enterKickoff(blank, kickoffTeam, 0);
}

const finiteOr0 = (v: number): number => (Number.isFinite(v) ? v : 0);

/** Input đến từ bên ngoài: NaN/Infinity → 0, hướng dài hơn 1 bị kẹp, nút ép về boolean. */
function sanitizeInput(input: PlayerInput): PlayerInput {
  return {
    move: clampLength(vec2(finiteOr0(input.move.x), finiteOr0(input.move.y)), 1),
    pass: !!input.pass,
    lob: !!input.lob,
    shoot: !!input.shoot,
    sprint: !!input.sprint,
    switch: !!input.switch,
    through: !!input.through,
    modifier: !!input.modifier,
    finesse: !!input.finesse,
    adjust: !!input.adjust,
  };
}

/** Người vừa chuyền/sút/mất bóng không chạm lại được bóng trong bấy nhiêu tick (0,2 s). */
export const KICK_LOCK_TICKS = 12;
/** Lệnh chờ đánh đầu / sút một chạm sau khi thả D: tối đa chừng này tick (0.3 s). */
export const AERIAL_PENDING_TICKS = 18;
/** Bóng bổng/đường chuyền cách người chơi không quá chừng này (m) thì giữ D chuyển sang nạp lực đón bóng. */
export const AERIAL_INCOMING_RADIUS = 8;
/** Tự đổi người đón bóng bổng: người mới phải gần điểm rơi hơn người cũ ít nhất chừng này (m). */
export const AERIAL_SWITCH_MARGIN = 1.5;
/** Bóng bổng chỉ tính khi bay cao quá chừng này (m): thấp hơn thì chân đón được, khỏi đổi người. */
const AERIAL_MIN_APEX = 1.5;

/** Điểm rơi đầu tiên của bóng đang bay (mô phỏng bằng chính vật lý bóng); null nếu không bay cao hoặc rơi ngoài sân. */
export function aerialLanding(ball: BallState): Vec2 | null {
  let b = ball;
  let apex = b.z;
  for (let i = 0; i < 60; i++) {
    const next = stepBall(b, 'home', TICK_DT * 2).ball;
    if (next === b) return null;
    apex = Math.max(apex, next.z);
    if (next.z <= 0 || (b.vz < 0 && next.vz > 0)) {
      return apex >= AERIAL_MIN_APEX ? next.pos : null;
    }
    b = next;
  }
  return null;
}

/** Đỡ bóng mượt: số tick bóng nội suy về điểm dẫn bóng, và hệ số giảm tốc của người đỡ. */
export const RECEIVE_TICKS = 9;
export const RECEIVE_MOVE_SCALE = 0.5;
/** Chuyền thấp không có người nhận trong hướng bấm thì bóng đi chừng này mét. */
const LOOSE_PASS_DIST = 15;
/** Chuyền bổng không có người nhận thì bóng đi chừng này phần tầm chuyền bổng. */
const LOOSE_LOB_RANGE_FRAC = 0.6;
type Button = Exclude<keyof PlayerInput, 'move'>;

/** Người nhận còn tự chạy đón thêm chừng này tick sau lúc bóng dự kiến tới. */
const RECEIVE_GRACE_TICKS = 20;

/**
 * Người chơi chuyền từ `from` theo hướng `dir` (có hỗ trợ chuyền): đón trước đồng đội gần nhất
 * trong hướng, bóng đi chuẩn; không có ai thì vào khoảng trống. `receiver` là người nhận dự kiến
 * và chỗ bóng tới (null khi chuyền vào khoảng trống).
 */
function kickPass(
  players: readonly PlayerState[],
  passer: PlayerState,
  from: Vec2,
  dir: Vec2,
  kind: PassKind,
  rng: RngState,
  tick: number,
  /** Lực chuyền 0…1 (giữ S/A); 0 = bấm nhanh, như bóng chết và trước khi có thanh lực. */
  power = 0,
): { ball: BallState; rng: RngState; receiver: PassReceiver | null } {
  const range = kind === 'lob' ? lobRangeFor(passer.stats.passing) : Infinity;
  const target = choosePassTarget(players, passer, dir, range, kind, power, true);
  const looseDist =
    kind === 'lob'
      ? range * (LOOSE_LOB_RANGE_FRAC + (1 - LOOSE_LOB_RANGE_FRAC) * power)
      : LOOSE_PASS_DIST * (1 + power);
  const to = target
    ? passLeadPoint(from, target, kind)
    : add(from, scale(normalize(dir), looseDist));
  const errorMult = target ? PASS_ASSIST_ERROR_MULT : 1;
  const travelTicks = Math.ceil(passTravelTime(length(sub(to, from)), kind) / TICK_DT);
  const receiver = target
    ? { playerId: target.id, point: to, untilTick: tick + travelTicks + RECEIVE_GRACE_TICKS }
    : null;
  return { ...passBall(passer, from, to, kind, rng, errorMult, power), receiver };
}

/** Máy thực hiện tình huống cố định: số tick quay mặt về hướng đá trước khi bóng rời chân. */
const CPU_AIM_TICKS = 12;

/** AI chỉ đá khi hướng đá lệch hướng mặt không quá ~30° (cos); lệch hơn thì xoay người trước. */
export const AI_KICK_FACING_COS = 0.85;
/** Độ lớn cần analog khi AI xoay người để đá (chậm lại, giữ bóng trong chân). */
const AI_TURN_MOVE = 0.3;

/** Thủ môn không cầm bóng nhìn về phía bóng (không quay lưng ra sân khi lùi về vạch); quá gần thì nhìn ra sân. */
function keeperFacing(gk: PlayerState, ball: Vec2, half: 1 | 2): PlayerState {
  const d = sub(ball, gk.pos);
  const facing = length(d) > 0.5 ? normalize(d) : vec2(attackSign(gk.team, half), 0);
  return { ...gk, facing };
}

/** Hướng cần xoay tới trước khi đá, hoặc null nếu đã đủ thẳng hướng mặt. */
function kickAim(
  carrier: PlayerState,
  action: Exclude<CarrierAction, { type: 'dribble' }>,
): Vec2 | null {
  const to = sub(action.type === 'shoot' ? action.target : action.to, carrier.pos);
  if (length(to) === 0) return null;
  const dir = normalize(to);
  return dot(dir, carrier.facing) >= AI_KICK_FACING_COS ? null : dir;
}

/** Thủ môn ném tay: bóng rời tay ở độ cao vai (m) với vận tốc đứng hướng lên (m/s). */
export const THROW_RELEASE_HEIGHT = 1.5;
export const THROW_RELEASE_VZ = 2;

/** Chọc khe bấm nhanh: bóng tới trước người nhận chừng này mét theo hướng tấn công (task 5.16). */
export const THROUGH_LEAD = 4;
/** Chọc khe đầy thanh lực: bóng tới trước người nhận chừng này mét (task 5.23). */
export const THROUGH_LEAD_MAX = 9;
/**
 * Chọc khe chỉ dùng phần này của lực để tăng tốc độ bóng lúc tới nơi (chuyền thường dùng đủ): đầy
 * lực thì bóng tới chân ~8 m/s thay vì 12 m/s — người chơi thấy chọc khe căng quá, ảo (16/11/2026).
 */
export const THROUGH_ARRIVAL_POWER_MULT = 1 / 3;

/**
 * Người chơi chọc khe (W / Q+W): như `kickPass` nhưng đích là khoảng trống phía trước người nhận theo
 * hướng tấn công `attack`, người nhận chạy đón. Không có ai trong hướng thì chuyền vào khoảng trống.
 * `power` 0…1 (giữ W): lực lớn thì ưu tiên người xa hơn, bóng dẫn xa hơn trước người nhận và đi căng hơn.
 */
function throughPass(
  players: readonly PlayerState[],
  passer: PlayerState,
  from: Vec2,
  dir: Vec2,
  kind: PassKind,
  attack: 1 | -1,
  rng: RngState,
  tick: number,
  power = 0,
): { ball: BallState; rng: RngState; receiver: PassReceiver | null } {
  const range = kind === 'lob' ? lobRangeFor(passer.stats.passing) : Infinity;
  const target = choosePassTarget(players, passer, dir, range, kind, power, true);
  if (!target) return kickPass(players, passer, from, dir, kind, rng, tick, power);
  const leadM = THROUGH_LEAD + (THROUGH_LEAD_MAX - THROUGH_LEAD) * power;
  const lead = add(passLeadPoint(from, target, kind), vec2(attack * leadM, 0));
  const to = vec2(Math.max(-HALF_LENGTH + 1, Math.min(HALF_LENGTH - 1, lead.x)), lead.y);
  const travelTicks = Math.ceil(passTravelTime(length(sub(to, from)), kind) / TICK_DT);
  const receiver = {
    playerId: target.id,
    point: to,
    untilTick: tick + travelTicks + RECEIVE_GRACE_TICKS,
  };
  const passPow = power * THROUGH_ARRIVAL_POWER_MULT;
  return { ...passBall(passer, from, to, kind, rng, PASS_ASSIST_ERROR_MULT, passPow), receiver };
}

/** Người nhận đường chuyền của AI (chạy đón bóng như đường chuyền của người chơi). */
function aiReceiver(
  action: Exclude<CarrierAction, { type: 'dribble' }>,
  from: Vec2,
  tick: number,
): PassReceiver | null {
  if (action.type !== 'pass' || action.targetId === null) return null;
  const travelTicks = Math.ceil(
    passTravelTime(length(sub(action.to, from)), action.kind) / TICK_DT,
  );
  return {
    playerId: action.targetId,
    point: action.to,
    untilTick: tick + travelTicks + RECEIVE_GRACE_TICKS,
  };
}

/** Thủ môn bắt đầu lấy đà: bóng rời tay/chân sau KEEPER_WINDUP_TICKS. */
const startWindup = (
  playerId: string,
  tick: number,
  style: Windup['style'],
  kick: WindupKick,
): Windup => ({ playerId, releaseTick: tick + KEEPER_WINDUP_TICKS, style, kick });

/**
 * Lấy đà xong: đá/ném từ `from`, đích chuyền tính lại theo vị trí đồng đội lúc này (đồng đội đã chạy
 * thêm trong lúc lấy đà). `receiver` chỉ có với cú chuyền của người chơi.
 */
function releaseWindup(
  state: MatchState,
  players: readonly PlayerState[],
  windup: Windup,
  from: Vec2,
  rng: RngState,
  tick: number,
): { ball: BallState; rng: RngState; shot: boolean; receiver: PassReceiver | null } {
  const kick = releaseWindupKick(state, players, windup, from, rng, tick);
  if (windup.style !== 'throw') return kick;
  // Ném tay: bóng rời tay ở độ cao vai, bay lên một chút rồi rơi xuống lăn tiếp.
  return { ...kick, ball: { ...kick.ball, z: THROW_RELEASE_HEIGHT, vz: THROW_RELEASE_VZ } };
}

function releaseWindupKick(
  state: MatchState,
  players: readonly PlayerState[],
  windup: Windup,
  from: Vec2,
  rng: RngState,
  tick: number,
): { ball: BallState; rng: RngState; shot: boolean; receiver: PassReceiver | null } {
  const keeper = players.find((p) => p.id === windup.playerId)!;
  const k = windup.kick;
  if (k.type === 'assisted') {
    return {
      ...kickPass(players, asKicker(keeper), from, k.dir, k.kind, rng, tick, k.power),
      shot: false,
    };
  }
  const target =
    k.type === 'pass' && k.targetId !== null ? players.find((p) => p.id === k.targetId) : undefined;
  const action =
    target && k.type === 'pass' ? { ...k, to: passLeadPoint(from, target, k.kind) } : k;
  const profile = aiProfile(state, keeper.team);
  return {
    ...performKick(keeper, from, action, rng, profile),
    receiver: aiReceiver(k, from, tick),
  };
}

/** Khung thành nhà của `team` trong hiệp `half`. */
const ownGoalOf = (team: TeamSide, half: 1 | 2): Vec2 =>
  vec2(-attackSign(team, half) * HALF_LENGTH, 0);

/** Đội máy theo mức độ khó; cầu thủ AI cùng đội người chơi dùng profile đồng đội. */
const aiProfile = (state: MatchState, team: TeamSide): AiProfile =>
  isHuman(state, team) ? AI_PROFILES[state.homeAi] : AI_PROFILES[state.difficulty];

/** Cầu thủ đang nhận input của từng đội; null với đội máy và khi autopilot (AI điều khiển cả đội). */
const humansOf = (
  state: MatchState,
  controlledId: Record<TeamSide, string>,
): Record<TeamSide, string | null> => ({
  home: state.autopilot || !isHuman(state, 'home') ? null : controlledId.home,
  away: state.autopilot || !isHuman(state, 'away') ? null : controlledId.away,
});

/** AI chuyền/sút theo quyết định, sai số nhân theo profile. `shot`: có tính là cú sút không. */
function performKick(
  player: PlayerState,
  from: Vec2,
  action: Exclude<CarrierAction, { type: 'dribble' }>,
  rng: RngState,
  profile: AiProfile,
): { ball: BallState; rng: RngState; shot: boolean } {
  const kicker = asKicker(player);
  if (action.type === 'shoot') {
    const kick = shootBall(kicker, from, action.target, action.power, rng, profile.shotErrorMult);
    return { ...kick, shot: true };
  }
  const kick = passBall(kicker, from, action.to, action.kind, rng, profile.passErrorMult);
  return { ...kick, shot: false };
}

/** Cú sút mới bay đi (thủ môn đội kia bắt đầu phản ứng), hoặc null nếu là đường chuyền. */
const shotFrom = (shot: boolean, team: TeamSide, tick: number): MatchState['lastShot'] =>
  shot ? { team, tick } : null;

/**
 * Thủ môn phát/ném bóng không tính vào số cú sút hiển thị (vẫn đặt `lastShot` để thủ môn đối phương
 * phản ứng như cũ); `kicker` bỏ trống = cú sút luôn tính (phạt đền, đánh đầu, một chạm).
 */
const addShot = (
  shots: Record<TeamSide, number>,
  team: TeamSide,
  kicker?: PlayerState,
): Record<TeamSide, number> =>
  kicker?.position === 'GK'
    ? shots
    : {
        ...shots,
        [team]: shots[team] + 1,
      };

/**
 * AI tầng đội cho tick này: lập lại kế hoạch hai đội nếu tới hạn, trả kế hoạch mới và hàm cho input
 * di chuyển của từng cầu thủ AI (người do người chơi điều khiển `humanIds` và mọi người khi tắt AI:
 * đứng yên).
 */
function runTeamAi(
  state: MatchState,
  players: readonly PlayerState[],
  ball: BallState,
  ballOwnerId: string | null,
  restartTeam: TeamSide | null,
  humanIds: Record<TeamSide, string | null>,
  tick: number,
): { ai: MatchState['ai']; moveOf: (p: PlayerState) => { move: Vec2; sprint: boolean } } {
  const still = { move: ZERO, sprint: false };
  if (!state.ai) return { ai: null, moveOf: () => still };
  const prev = state.ai;
  const think = (team: TeamSide) => {
    const profile = aiProfile(state, team);
    return thinkTeam(
      prev[team],
      {
        team,
        half: state.half,
        formation: state.formations[team],
        players,
        ball,
        ballOwnerId,
        restartTeam,
        aggression: profile.aggression,
        controlledId: humanIds[team],
        avoidId: state.restartToucher,
      },
      tick,
      profile.reactionDelayTicks,
    );
  };
  const ai = { home: think('home'), away: think('away') };
  const moveOf = (p: PlayerState) =>
    p.id === humanIds[p.team]
      ? still
      : aiMove(
          p,
          ai[p.team].plan,
          players,
          ball,
          ballOwnerId,
          state.half,
          aiProfile(state, p.team).aggression,
          state.backPass,
        );
  return { ai, moveOf };
}

/**
 * Chạy một tick cố định (TICK_DT). Hàm thuần: không sửa `state`, không đọc đồng hồ thật.
 * Theo phase: `play` → chơi bóng; `kickoff`/`dead_ball` → chờ thực hiện lại bóng;
 * `half_time` → chờ bấm chuyền để đá hiệp 2 (tối đa HALF_TIME_MAX_TICKS); `full_time` → trả nguyên
 * state.
 * Đồng hồ chạy ở mọi phase trừ `half_time`/`full_time`.
 */
export function step(state: MatchState, rawInput: PlayerInput): MatchState {
  return stepBoth(state, { home: rawInput, away: NO_INPUT });
}

/** Như `step`, nhưng mỗi đội người có input riêng (PvP). Đội máy bỏ qua input của mình. */
export function stepBoth(state: MatchState, inputs: TeamInputs): MatchState {
  if (state.phase === 'full_time') return state;
  const advanced = advance(state, inputs);
  const next = { ...advanced, stats: trackStats(state, advanced) };
  const prev = state.actionDeadline;
  const home = nextDeadline(prev.home, next, 'home');
  const away = nextDeadline(prev.away, next, 'away');
  return home === next.actionDeadline.home && away === next.actionDeadline.away
    ? next
    : { ...next, actionDeadline: { home, away } };
}

/**
 * Hạn chót người chơi phải tự thực hiện ở state `s` (`prev`: hạn chót tick trước, giữ nguyên object
 * nếu không đổi): mọi tình huống cố định của đội người chơi tính từ `readyTick` (người thực hiện đã
 * đứng trước bóng, chuyển cảnh đã xong — luật 3); thủ môn do người chơi cầm đang ôm bóng bằng tay
 * tính từ lúc bắt đầu ôm. Autopilot thì không có.
 */
function nextDeadline(
  prev: ActionDeadline | null,
  s: MatchState,
  team: TeamSide,
): ActionDeadline | null {
  if (s.autopilot || !isHuman(s, team) || s.deadPause) return null;
  const r = s.restart;
  if (r) {
    if (r.team !== team) return null;
    const deadlineTick = r.readyTick + SET_PIECE_MAX_TICKS;
    return prev?.kind === r.type &&
      prev.playerId === r.takerId &&
      prev.deadlineTick === deadlineTick
      ? prev
      : { kind: r.type, playerId: r.takerId, deadlineTick };
  }
  const holder = s.ballOwnerId === null ? undefined : s.players.find((p) => p.id === s.ballOwnerId);
  if (
    s.phase !== 'play' ||
    !holder ||
    holder.team !== team ||
    holder.id !== s.controlledId[team] ||
    !isKeeperHandling(holder, s.half, s.backPass)
  ) {
    return null;
  }
  // Tính từ lúc bắt đầu cầm bóng (không phải lúc vào vòng cấm): ra/vào vòng cấm không đặt lại hạn.
  const deadlineTick = s.ownerSinceTick + KEEPER_HOLD_MAX_TICKS;
  return prev?.kind === 'keeper_hold' &&
    prev.playerId === holder.id &&
    prev.deadlineTick === deadlineTick
    ? prev
    : { kind: 'keeper_hold', playerId: holder.id, deadlineTick };
}

/**
 * Cú sút chưa phân định sau tick này: cú sút mới (`lastShot` vừa đặt ở tick này) hoặc cú đang theo
 * dõi, còn tính tới khi bóng chết (vào lưới / ra ngoài), có người giữ bóng, đội kia chạm bóng làm
 * bóng đổi hướng ra xa khung thành (thủ môn cản) hoặc quá WHISTLE_SHOT_WAIT_TICKS. Chạm nhẹ mà bóng
 * vẫn đi về khung thành thì vẫn chờ.
 */
function trackShot(prev: MatchState['shotInFlight'], s: MatchState): MatchState {
  const shot =
    s.lastShot && s.lastShot.tick === s.tick ? { team: s.lastShot.team, tick: s.tick } : prev;
  const pending =
    shot !== null &&
    s.restart === null &&
    s.deadPause === null &&
    s.ballOwnerId === null &&
    (s.lastTouchTeam === shot.team || s.ball.vel.x * attackSign(shot.team, s.half) > 0) &&
    s.tick - shot.tick < WHISTLE_SHOT_WAIT_TICKS;
  const shotInFlight = pending ? shot : null;
  return shotInFlight === s.shotInFlight ? s : { ...s, shotInFlight };
}

function advance(state: MatchState, rawInputs: TeamInputs): MatchState {
  const pick = (t: TeamSide) =>
    state.autopilot || !isHuman(state, t) ? NO_INPUT : sanitizeInput(rawInputs[t]);
  const inputs: TeamInputs = { home: pick('home'), away: pick('away') };
  const pressed: Pressed = (t, b) => inputs[t][b] && !state.input[t][b];
  const tick = state.tick + 1;

  if (state.phase === 'half_time') {
    const ready = state.humans.filter((t) => state.halfTimeReady.includes(t) || pressed(t, 'pass'));
    const waiting = { ...state, tick, input: inputs, halfTimeReady: ready };
    const timeUp = state.halfTimeEndTick !== null && tick >= state.halfTimeEndTick;
    const allReady = ready.length > 0 && ready.length === state.humans.length;
    return allReady || state.autopilot || timeUp ? startSecondHalf(waiting, tick) : waiting;
  }
  if (state.phase === 'shootout') return stepShootout(state, inputs, pressed, tick);
  const played = state.deadPause
    ? stepPause(state, inputs, tick)
    : state.restart
      ? stepDeadBall(state, inputs, pressed, tick)
      : trackDoubleTouch(state, stepPlay(state, inputs, pressed, tick), tick);
  const next = runClock(trackSetPiece(state, trackShot(state.shotInFlight, played)));
  if (!next.ballDead || state.ballDead) return next;
  // Bóng vừa chết: đội máy (và đội người chơi khi tự đá) thay cầu thủ kiệt sức.
  const cpuTeams = TEAMS.filter((t) => !isHuman(next, t));
  return (next.autopilot ? [...cpuTeams, ...next.humans] : cpuTeams).reduce(
    (s, t) => autoSubstitute(s, t),
    next,
  );
}

/** Phạt góc, hoặc đá phạt trong SET_PIECE_THREAT_DIST tính từ khung thành bị tấn công. */
const dangerousSetPiece = (r: Restart, half: 1 | 2): boolean =>
  r.type === 'corner' || (r.type === 'free_kick' && nearGoal(r.spot, r.team, half));
const nearGoal = (pos: Vec2, team: TeamSide, half: 1 | 2): boolean =>
  length(sub(pos, vec2(attackSign(team, half) * HALF_LENGTH, 0))) <= SET_PIECE_THREAT_DIST;

/**
 * Pha tấn công từ tình huống cố định nguy hiểm sau tick này: bắt đầu lúc bóng vừa được đá đi, hết
 * khi bóng chết, đội phòng ngự giữ bóng, bóng ra xa khung thành hoặc quá WHISTLE_SET_PIECE_WAIT_TICKS.
 */
function trackSetPiece(prev: MatchState, s: MatchState): MatchState {
  const r = prev.restart;
  let threat = s.setPieceThreat;
  if (r && !s.restart && dangerousSetPiece(r, s.half)) {
    threat = { team: r.team, untilTick: s.tick + WHISTLE_SET_PIECE_WAIT_TICKS };
  } else if (threat) {
    const owner = s.players.find((p) => p.id === s.ballOwnerId);
    const over =
      s.ballDead ||
      s.tick >= threat.untilTick ||
      owner?.team === other(threat.team) ||
      !nearGoal(s.ball.pos, threat.team, s.half);
    if (over) threat = null;
  }
  return threat === s.setPieceThreat ? s : { ...s, setPieceThreat: threat };
}

/**
 * Hết giờ mà chưa được thổi còi: đang chờ đá phạt đền / phạt góc / đá phạt gần khung thành, cú sút
 * đang bay chưa phân định (PRD §5), hoặc pha tấn công từ tình huống cố định chưa xong. Tất cả đều có
 * trần thời gian nên hiệp luôn kết thúc.
 */
const whistleHeld = (s: MatchState): boolean =>
  s.shotInFlight !== null ||
  s.setPieceThreat !== null ||
  (s.restart !== null &&
    (s.restart.type === 'penalty' || dangerousSetPiece(s.restart, s.half)) &&
    s.tick - s.restart.startTick < WHISTLE_PENALTY_WAIT_TICKS);

/** Đang chờ thực hiện tình huống cố định: đồng hồ chạy nửa tốc độ. */
const SLOW_CLOCK_RESTARTS: ReadonlySet<RestartType> = new Set([
  'free_kick',
  'corner',
  'penalty',
  'throw_in',
]);

/**
 * Đồng hồ chạy thêm một tick; hết hiệp thì sang nghỉ giữa hiệp, hết trận, hoặc luân lưu nếu hoà
 * sau hiệp 2. Hết giờ lúc chờ phạt đền / cú sút đang bay: đồng hồ đứng ở tick cuối tới khi xong.
 */
function runClock(state: MatchState): MatchState {
  if (state.deadPause) return state;
  const slow = state.restart !== null && SLOW_CLOCK_RESTARTS.has(state.restart.type);
  if (slow && state.tick % 2 === 1) return state;
  const halfTick = state.halfTick + 1;
  const clock = advanceClock(halfTick, state.halfLengthSec, state.stoppage, state.addedMinutes);
  if (!clock.halfOver) return { ...state, halfTick, addedMinutes: clock.addedMinutes };
  if (whistleHeld(state)) return { ...state, addedMinutes: clock.addedMinutes };
  const ended = { ...state, halfTick, addedMinutes: clock.addedMinutes };
  if (state.half === 1) return whistle(ended, 'half_time');
  return state.score.home === state.score.away ? enterShootout(ended) : whistle(ended, 'full_time');
}

/** Còi nghỉ giữa hiệp / hết trận: bóng chết tại chỗ, huỷ mọi thao tác đang dở. */
function whistle(state: MatchState, phase: 'half_time' | 'full_time'): MatchState {
  return {
    ...state,
    phase,
    ballDead: true,
    restart: null,
    ballOwnerId: null,
    kickLock: null,
    shotChargeTicks: { home: 0, away: 0 },
    passCharge: { home: null, away: null },
    aerialPending: { home: null, away: null },
    aerialSwitched: { home: false, away: false },
    firstTouch: null,
    windup: null,
    passReceiver: noReceivers(),
    backPass: null,
    restartToucher: null,
    lastShot: null,
    shotInFlight: null,
    setPieceThreat: null,
    halfTimeEndTick: phase === 'half_time' ? state.tick + HALF_TIME_MAX_TICKS : null,
    halfTimeReady: [],
    ball: restingBall(state.ball.pos),
  };
}

/** Hoà sau 2 hiệp: vào luân lưu, đội nhà sút trước. */
function enterShootout(state: MatchState): MatchState {
  const shootout = {
    home: [],
    away: [],
    first: 'home' as const,
    kicking: 'home' as const,
    kickTick: null,
  };
  return setupShootoutKick({ ...state, shootout }, state.tick);
}

/**
 * Đặt lượt sút kế: phạt đền về khung thành đội sút tấn công ở hiệp 2, người sút theo thứ tự
 * `shooterFor`. Lượt của đội người chơi thì người chơi cầm người sút.
 */
function setupShootoutKick(state: MatchState, tick: number): MatchState {
  const so = state.shootout!;
  const team = nextShooter(so, so.first);
  const taker = shooterFor(state.players, team, so[team].length);
  const spot = vec2(attackSign(team, state.half) * (HALF_LENGTH - PENALTY_SPOT_DIST), 0);
  // Lượt đầu vào thẳng; các lượt sau phần hiển thị cho xem kết quả lượt vừa sút rồi mới che màn.
  const holdTicks = so.home.length + so.away.length > 0 ? SHOOTOUT_HOLD_TICKS : 0;
  const plan: RestartPlan = { type: 'penalty', team, spot };
  const dead = enterDeadBall(state, state.players, plan, tick, holdTicks, taker.id);
  return { ...dead, phase: 'shootout', shootout: { ...so, kicking: team, kickTick: null } };
}

/**
 * Một tick luân lưu: chờ sút như phạt đền (`stepDeadBall`), rồi cho bóng chạy (`stepPlay`) tới khi
 * phân định lượt: vào lưới, hoặc hỏng.
 * Bàn luân lưu và cú sút không tính vào tỉ số / thống kê trận. Đồng hồ không chạy.
 */
function stepShootout(
  state: MatchState,
  inputs: TeamInputs,
  pressed: Pressed,
  tick: number,
): MatchState {
  const so = state.shootout!;
  if (state.restart) {
    const next = stepDeadBall(state, inputs, pressed, tick);
    const kicked = next.restart === null;
    return {
      ...next,
      phase: 'shootout',
      shots: state.shots,
      shootout: kicked ? { ...so, kickTick: tick } : so,
    };
  }
  const next = stepPlay(state, inputs, pressed, tick);
  const team = so.kicking;
  const scored = next.score[team] > state.score[team];
  // Hỏng: bóng ra ngoài (sang bóng chết), thủ môn chạm/bắt (đội kia chạm cuối), có người khống
  // chế bóng bật ra, hoặc quá lâu.
  const over =
    scored ||
    next.phase !== 'shootout' ||
    next.lastTouchTeam !== team ||
    next.ballOwnerId !== null ||
    tick - (so.kickTick ?? tick) >= SHOOTOUT_KICK_TICKS;
  if (!over) return { ...next, phase: 'shootout', shots: state.shots };
  let tally = { ...so, [team]: [...so[team], scored] };
  let rng = next.rng;
  if (tally.home.length === tally.away.length) {
    const [coin, r] = nextFloat(rng);
    const capped = capTally(tally, coin);
    if (capped !== tally) rng = r;
    tally = capped;
  }
  // Vào lưới: `stepPlay` đã xếp mọi người về vị trí giao bóng — luân lưu không giao bóng, ai ở đâu
  // đứng yên đó (người sút lượt kế được đặt thẳng vào chấm phạt đền).
  const players = scored ? state.players : next.players;
  const after: MatchState = {
    ...next,
    players,
    rng,
    score: state.score,
    shots: state.shots,
    shootout: tally,
  };
  if (shootoutWinner(tally) === null) return setupShootoutKick(after, tick);
  return whistle({ ...after, ball: restingBall(after.ball.pos) }, 'full_time');
}

/** Hiệp 2: đổi sân, đội không giao bóng hiệp 1 giao bóng, đồng hồ và bù giờ về 0. */
function startSecondHalf(state: MatchState, tick: number): MatchState {
  const second: MatchState = {
    ...state,
    half: 2,
    halfTick: 0,
    stoppage: { overrunTicks: 0, goals: 0 },
    addedMinutes: null,
    halfTimeEndTick: null,
    halfTimeReady: [],
  };
  return enterKickoff(second, other(state.kickoffTeam), tick);
}

/**
 * Bóng chết: đội người bấm J/L để chuyền (hướng bấm chọn hướng chuyền), đá phạt và phạt đền thì
 * giữ-thả K để sút (phạt đền chỉ được sút); đội máy tự thực hiện sau 3 s. Tình huống nào của người
 * chơi (kể cả giao bóng, ném biên, phạt góc, phát bóng) chờ quá SET_PIECE_MAX_TICKS (15 s) kể từ
 * `readyTick` thì máy thực hiện hộ. Trong lúc chờ, người thực
 * hiện đứng yên sau bóng; cầu thủ người chơi đang cầm (nếu không phải người thực hiện) vẫn chạy được.
 * Chờ quá RESTART_GRACE_TICKS bị tính vào bù giờ.
 */
/** Biên an toàn (m) trong vòng cấm cho thủ môn ôm bóng: bóng trước tay vẫn nằm trong vòng cấm. */
const KEEPER_AREA_MARGIN = 1;

/** Kẹp điểm vào vòng cấm nhà (trừ biên nhỏ để bóng trong tay cũng nằm trong vòng cấm). */
function clampToOwnPenaltyArea(pos: Vec2, team: TeamSide, half: 1 | 2): Vec2 {
  const side = -attackSign(team, half);
  const maxDepth = HALF_LENGTH - KEEPER_AREA_MARGIN;
  const minDepth = HALF_LENGTH - PENALTY_AREA_DEPTH + KEEPER_AREA_MARGIN;
  const depth = Math.min(maxDepth, Math.max(minDepth, side * pos.x));
  const wide = PENALTY_AREA_WIDTH / 2 - KEEPER_AREA_MARGIN;
  return vec2(side * depth, Math.min(wide, Math.max(-wide, pos.y)));
}

function stepDeadBall(
  state: MatchState,
  inputs: TeamInputs,
  pressedBy: Pressed,
  tick: number,
): MatchState {
  const restart = state.restart!;
  // Nút của đội thực hiện (chỉ dùng khi đội đó là người chơi; đội máy có NO_INPUT).
  const input = inputs[restart.team];
  const pressed = (b: Button) => pressedBy(restart.team, b);
  const taker = state.players.find((p) => p.id === restart.takerId)!;
  const humanRestart = isHuman(state, restart.team) && !state.autopilot;
  const canShoot = restart.type === 'free_kick' || restart.type === 'penalty';
  const canPass = restart.type !== 'penalty';
  const goalSign = attackSign(restart.team, state.half);
  const pass = (kind: PassKind, dir: Vec2) =>
    kickPass(state.players, taker, restart.spot, dir, kind, state.rng, tick);
  // Phạt đền có hệ số sai số riêng (không theo mức độ khó); đá phạt sút như bóng sống.
  const penalty = restart.type === 'penalty';
  // Đá phạt, phạt góc, phát bóng của người chơi: mũi tên trái/phải xoay hướng ngắm (camera sau lưng
  // người đá), giữ Shift thì dời điểm chạm bóng (`rules/setPieceAim.ts`).
  // Ném biên đang lấy đà thì người ném cố ý ở xa điểm ném, không tính là "chưa tới".
  const throwIn = restart.type === 'throw_in';
  const takerFar =
    !restart.throwRunUp &&
    length(sub(taker.pos, restart.spot)) > DRIBBLE_OFFSET + RESTART_SETTLE_DIST;
  const aimed = humanRestart && AIMED_RESTARTS.has(restart.type);
  const adjusting = aimed && input.adjust && CONTACT_RESTARTS.has(restart.type);
  // Hướng vào sân của ném biên: (0, ∓1); camera truyền hình nhìn từ +y nên → luôn xoay sang phải màn hình.
  const throwBase = restartFacing(restart, state.half);
  // Người đá chưa tới bóng (hoặc đang lấy đà ném) thì chưa xoay.
  const turn =
    adjusting || takerFar || restart.throwRunUp
      ? 0
      : throwIn && throwBase.y > 0
        ? -input.move.x
        : input.move.x;
  const turned = aimed ? turnAim(restartAim(restart, state.half), turn) : null;
  const setAim = turned && throwIn ? clampThrowAim(turned, throwBase) : turned;
  const contact = adjusting ? moveContact(restartContact(restart), input.move) : restart.contact;
  // Đá phạt, phạt góc của người chơi: bóng đi theo điểm chạm đã chọn.
  const touch = <K extends { ball: BallState; rng: RngState }>(k: K): K =>
    humanRestart && CONTACT_RESTARTS.has(restart.type)
      ? { ...k, ...kickWithContact(k.ball, contact, taker.stats.shooting, k.rng) }
      : k;
  const humanShot = (chargeTicks: number) => ({
    ...shootBall(
      taker,
      restart.spot,
      setAim ? aimTarget(restart.spot, setAim, goalSign) : shotTarget(goalSign, input.move.y),
      shotPower(chargeTicks),
      state.rng,
    ),
    shot: true,
  });
  // Phạt đền của người chơi: nhả D thì lấy đà, trong lúc lấy đà mũi tên dời vòng ngắm.
  // Máy đá phạt đền cũng lấy đà (y, power bỏ qua: lúc bóng đi máy tự chọn cú sút).
  const runUp = penalty ? restart.penaltyRunUp : undefined;
  let penaltyRunUp =
    runUp && humanRestart
      ? { ...runUp, y: movePenaltyAim(runUp.y, input.move.x, goalSign) }
      : runUp;
  const release = (chargeTicks: number) => {
    if (penalty) {
      penaltyRunUp = {
        power: shotPower(chargeTicks),
        y: 0,
        releaseTick: tick + PENALTY_RUNUP_TICKS,
      };
      return null;
    }
    return touch(humanShot(chargeTicks));
  };

  // Mọi người đã được đặt vào vị trí lúc bóng chết (luật 2). Ai rời chỗ sau đó (người chơi chạy vào
  // khoảng cách cấm, bị chen) thì tự đi về; chưa xong thì chưa thực hiện được.
  // Phạt đền: hướng bấm chỉ dùng để nhắm lúc sút, người sút luôn quay mặt về khung thành.
  // Giao bóng: mũi tên không xoay người lúc chờ (khỏi lộ hướng chuyền), bấm S/A mới quay.
  const humanAim =
    setAim ??
    (humanRestart && restart.type !== 'penalty' && restart.type !== 'kickoff' ? input.move : ZERO);
  // Máy thực hiện: chọn hướng đá CPU_AIM_TICKS trước giờ đá, xoay mặt về đó và chờ rồi mới đá.
  let cpuAim = humanRestart || penalty ? undefined : restart.aim;
  if (
    !cpuAim &&
    !humanRestart &&
    !penalty &&
    !takerFar &&
    tick - restart.startTick >= RESTART_DELAY_TICKS - CPU_AIM_TICKS
  ) {
    const a = decideRestartKick(restart, state.players, state.half, state.rng).action;
    if (a.type !== 'dribble') {
      const d = sub(a.type === 'shoot' ? a.target : a.to, restart.spot);
      if (length(d) > 0) cpuAim = normalize(d);
      if (cpuAim && throwIn) cpuAim = clampThrowAim(cpuAim, throwBase);
    }
  }
  // Người thực hiện vừa đi tới bóng thì quay mặt về hướng thực hiện mặc định.
  const aim =
    length(humanAim) > 0
      ? humanAim
      : cpuAim
        ? cpuAim
        : takerFar
          ? restartFacing(restart, state.half)
          : ZERO;
  const timedOut = tick - restart.startTick >= RESTART_SETUP_MAX_TICKS;
  // Người chơi chờ quá hạn: máy thực hiện hộ (đang nạp lực sút thì sút luôn).
  const expired = humanRestart && tick >= restart.readyTick + SET_PIECE_MAX_TICKS;
  // Đã vào vị trí hay chưa xét theo hướng đang quay mặt: tới bóng rồi thì hướng bấm chỉ xoay người.
  // Đi quá lâu (bị chen) thì tick này đặt luôn mọi người vào vị trí, tick sau mới thực hiện.
  const targets = restartTargets(state.players, restart, state.half, takerFar ? aim : ZERO, tick);

  let kicked: {
    ball: BallState;
    rng: RngState;
    shot: boolean;
    receiver?: PassReceiver | null;
  } | null = null;
  let { rng, windup } = state;
  let shotChargeTicks = 0;
  let kickFacing: Vec2 | null = null;
  let passCharge: MatchState['passCharge'][TeamSide] = null;
  // Phát bóng: thủ môn lấy đà rồi bóng mới đi.
  const goalKick = restart.type === 'goal_kick';
  // Chuyền bóng chết như bóng sống: bấm S/A bắt đầu nạp lực, giữ thì lực tăng, nhả mới đá.
  let throwRunUp = restart.throwRunUp;
  // Ném biên: bóng rời tay trên đầu; tốc độ theo lực (9 → 18 m/s), hướng kẹp ±80° quanh hướng vào
  // sân (kể cả sau sai số chuyền), S = ném thấp, A = ném bổng.
  const throwKick = (dir: Vec2, kind: PassKind, power: number) => {
    const k = kickPass(state.players, taker, restart.spot, dir, kind, state.rng, tick, power);
    const speed = length(k.ball.vel);
    const d = clampThrowAim(speed > 0 ? scale(k.ball.vel, 1 / speed) : throwBase, throwBase);
    const [lo, hi] = THROW_SPEED_RANGE;
    const vel = scale(d, lo + (hi - lo) * power);
    return {
      ...k,
      ball: { ...k.ball, vel, vz: kind === 'lob' ? 4 : 1.5 },
      receiver: humanRestart ? k.receiver : null,
      shot: false,
    };
  };
  const releasePass = (charge: NonNullable<MatchState['passCharge'][TeamSide]>) => {
    const dir = setAim ?? (length(input.move) > 0 ? input.move : charge.dir);
    const power = passPower(charge.ticks);
    if (throwIn) {
      if (power >= THROW_RUNUP_MIN_POWER) {
        throwRunUp = { startTick: tick, power, dir, kind: charge.kind };
        return null;
      }
      return throwKick(dir, charge.kind, power);
    }
    if (goalKick) {
      windup = startWindup(taker.id, tick, 'kick', {
        type: 'assisted',
        kind: charge.kind,
        dir,
        power,
      });
      return null;
    }
    return touch({
      ...kickPass(state.players, taker, restart.spot, dir, charge.kind, state.rng, tick, power),
      shot: false,
    });
  };
  const charging = state.passCharge[restart.team];
  const ownCharge = state.shotChargeTicks[restart.team];
  const cpuKick = () => {
    const decided = decideRestartKick(restart, state.players, state.half, state.rng);
    if (throwIn && decided.action.type !== 'dribble') {
      // Máy ném biên: hướng về người nhận (kẹp ±80°), lực theo khoảng cách; xa thì lấy đà.
      const a = decided.action;
      const d = sub(a.type === 'shoot' ? a.target : a.to, restart.spot);
      const dir = cpuAim ?? clampThrowAim(length(d) > 0 ? normalize(d) : throwBase, throwBase);
      const kind = a.type === 'pass' ? a.kind : 'ground';
      const power = Math.min(1, Math.max(0, (length(d) - 5) / 15));
      rng = decided.rng;
      if (power >= THROW_RUNUP_MIN_POWER) throwRunUp = { startTick: tick, power, dir, kind };
      else kicked = throwKick(dir, kind, power);
    } else if (decided.action.type !== 'dribble' && goalKick) {
      windup = startWindup(taker.id, tick, 'kick', decided.action);
      rng = decided.rng;
    } else if (decided.action.type !== 'dribble') {
      const ai = aiProfile(state, restart.team);
      const profile = penalty ? { ...ai, shotErrorMult: PENALTY_ERROR_MULT } : ai;
      kicked = {
        ...performKick(taker, restart.spot, decided.action, decided.rng, profile),
        // Máy đá hộ người chơi: người chơi cầm luôn người nhận như khi tự chuyền.
        receiver: humanRestart ? aiReceiver(decided.action, restart.spot, tick) : null,
      };
    }
  };
  if (windup) {
    if (tick >= windup.releaseTick) {
      kicked = releaseWindup(state, state.players, windup, restart.spot, rng, tick);
      windup = null;
    }
  } else if (throwRunUp) {
    if (tick >= throwRunUp.startTick + THROW_RUNUP_TICKS) {
      kicked = throwKick(throwRunUp.dir, throwRunUp.kind, throwRunUp.power);
    }
  } else if (penaltyRunUp) {
    if (tick >= penaltyRunUp.releaseTick && !humanRestart) cpuKick();
    else if (tick >= penaltyRunUp.releaseTick) {
      const { y, power } = penaltyRunUp;
      kicked = { ...penaltyShot(taker, restart.spot, goalSign, y, power, state.rng), shot: true };
    }
  } else if (targets.size > 0) {
    // Còn người đang đi về vị trí.
  } else if (expired && ownCharge > 0) {
    kicked = release(ownCharge);
  } else if (expired && charging) {
    kicked = releasePass(charging);
  } else if (humanRestart && !expired) {
    if (charging && input[charging.kind === 'ground' ? 'pass' : 'lob']) {
      passCharge = {
        ...charging,
        ticks: Math.min(PASS_FULL_CHARGE_TICKS, charging.ticks + 1),
        dir: length(input.move) > 0 ? input.move : charging.dir,
      };
    } else if (charging) {
      kicked = releasePass(charging);
    } else if (canPass && (pressed('pass') || pressed('lob'))) {
      const dir = setAim ?? (length(input.move) > 0 ? input.move : taker.facing);
      const kind = pressed('pass') ? 'ground' : 'lob';
      // Giao bóng: lúc bấm mới quay mặt về hướng chuyền.
      if (restart.type === 'kickoff') kickFacing = dir;
      // Giao bóng, ném biên (camera TV) vẫn bấm là đá.
      if (aimed) passCharge = { kind, ticks: 1, dir, through: false };
      else kicked = { ...pass(kind, dir), shot: false };
    } else if (canShoot && input.shoot && (ownCharge > 0 || pressed('shoot'))) {
      shotChargeTicks = ownCharge + 1;
    } else if (canShoot && !input.shoot && ownCharge > 0) {
      kicked = release(ownCharge);
    }
  } else if (penalty && !humanRestart && cpuRestartDue(restart, tick)) {
    penaltyRunUp = { power: 0, y: 0, releaseTick: tick + PENALTY_RUNUP_TICKS };
  } else if (expired || cpuRestartDue(restart, tick)) {
    cpuKick();
  }

  if (kicked) {
    // Phạt đền: thủ môn đội kia đoán hướng ngay lúc sút.
    let lastShot = shotFrom(kicked.shot, restart.team, tick);
    const keeper = state.players.find((p) => p.position === 'GK' && p.team !== restart.team);
    if (restart.type === 'penalty' && lastShot && keeper) {
      const guessMult = aiProfile(state, keeper.team).penaltyGuessMult;
      const g = penaltyGuess(keeper, kicked.ball, kicked.rng, guessMult);
      kicked = { ...kicked, rng: g.rng };
      if (g.guess) lastShot = { ...lastShot, keeperGuess: g.guess };
    }
    // Ném biên bằng tay: bóng rời tay trên đầu chứ không lăn từ chân.
    const ball =
      restart.type === 'throw_in' ? { ...kicked.ball, z: THROW_IN_RELEASE_Z } : kicked.ball;
    const receiver = kicked.receiver ?? null;
    return {
      ...state,
      tick,
      phase: 'play',
      ballDead: false,
      restart: null,
      rng: kicked.rng,
      ball,
      // Người vừa tới sát chỗ ở tick trước: đứng đúng vị trí lúc bóng đi.
      players: holdRestart(state.players, restart, state.half, kickFacing ?? ZERO, tick),
      ballOwnerId: null,
      ownerSinceTick: tick,
      // Người chơi chuyền bóng chết: đổi ngay sang người nhận, người nhận tự chạy đón (5.17).
      controlledId:
        humanRestart && receiver
          ? { ...state.controlledId, [restart.team]: receiver.playerId }
          : state.controlledId,
      passReceiver: humanRestart ? receiverOf(restart.team, receiver) : noReceivers(),
      windup: null,
      backPass: kickedBy(taker),
      kickLock: { playerId: taker.id, untilTick: tick + KICK_LOCK_TICKS },
      restartToucher: state.shootout ? null : taker.id,
      lastTouchTeam: restart.team,
      shotChargeTicks: { home: 0, away: 0 },
      passCharge: { home: null, away: null },
      aerialPending: { home: null, away: null },
      aerialSwitched: { home: false, away: false },
      firstTouch: null,
      shots: kicked.shot
        ? addShot(state.shots, restart.team, restart.type === 'penalty' ? undefined : taker)
        : state.shots,
      lastShot,
      input: inputs,
    };
  }

  const controlledId = { ...state.controlledId };
  for (const t of state.humans) {
    if (humanRestart && t === restart.team) continue;
    if (pressedBy(t, 'switch') || pressedBy(t, 'pass')) {
      controlledId[t] = chooseSwitchTarget(state.players, t, restart.spot, controlledId[t]);
    }
  }
  const human = humansOf(state, controlledId);
  // Đội hình giữ nguyên lúc chờ giao bóng; phạt đền thì mọi người đứng ngoài vòng cấm chờ.
  const aiActive = restart.type !== 'kickoff' && restart.type !== 'penalty';
  const { ai, moveOf } = aiActive
    ? runTeamAi(state, state.players, state.ball, null, restart.team, human, tick)
    : { ai: state.ai, moveOf: () => ({ move: ZERO, sprint: false }) };
  const moved = separatePlayers(
    state.players.map((p) => {
      const target = targets.get(p.id);
      if (target) {
        const m = arrive(p, target, false);
        return stepPlayer(p, m.move, m.sprint);
      }
      if (p.id === taker.id) return stepPlayer(p, ZERO, false);
      if (p.id === human[p.team]) return stepPlayer(p, inputs[p.team].move, inputs[p.team].sprint);
      const m = moveOf(p);
      return stepPlayer(p, m.move, m.sprint);
    }),
  );
  // Ai đã tới chỗ thì giữ đúng vị trí (người thực hiện sau bóng, đối phương ngoài khoảng cách).
  const held = holdRestart(moved, restart, state.half, aim, tick);
  const players = moved.map((p, i) => (targets.has(p.id) && !timedOut ? p : held[i]!));
  const overrun = tick - restart.startTick > RESTART_GRACE_TICKS ? 1 : 0;
  return {
    ...state,
    tick,
    rng,
    windup,
    restart: {
      ...restart,
      ...(setAim
        ? { aim: throwRunUp ? throwRunUp.dir : setAim, contact }
        : cpuAim && !restart.aim
          ? { aim: cpuAim }
          : {}),
      ...(penaltyRunUp && !setAim ? { penaltyRunUp } : {}),
      ...(throwRunUp ? { throwRunUp } : {}),
    },
    players,
    controlledId,
    ai,
    shotChargeTicks: { home: 0, away: 0, [restart.team]: shotChargeTicks },
    passCharge: { home: null, away: null, [restart.team]: passCharge },
    aerialPending: { home: null, away: null },
    aerialSwitched: { home: false, away: false },
    firstTouch: null,
    stoppage: { ...state.stoppage, overrunTicks: state.stoppage.overrunTicks + overrun },
    input: inputs,
  };
}

/**
 * Luật chạm hai lần: người thực hiện tình huống cố định chạm bóng lần nữa trước khi người khác chạm
 * → đá phạt gián tiếp (ở đây là đá phạt thường) cho đội kia tại chỗ bóng. Chạm = bóng dính chân
 * (đổi chủ) hoặc có khoá chạm mới (đánh đầu, móc bóng, cản phá, bật chân); người khác chạm thì xoá.
 */
function trackDoubleTouch(prev: MatchState, next: MatchState, tick: number): MatchState {
  const taker = prev.restartToucher;
  if (taker === null || next.ballDead) return next;
  const toucher =
    next.ballOwnerId !== null && next.ballOwnerId !== prev.ballOwnerId
      ? next.ballOwnerId
      : next.kickLock && next.kickLock !== prev.kickLock
        ? next.kickLock.playerId
        : null;
  if (toucher === null) return next;
  if (toucher !== taker) return { ...next, restartToucher: null };
  const offender = next.players.find((p) => p.id === taker);
  if (!offender) return { ...next, restartToucher: null };
  return enterPause(
    { ...next, lastTouchTeam: other(offender.team) },
    indirectFreeKick(offender.team, next.ball.pos),
    tick,
    FOUL_PAUSE_TICKS,
    true,
  );
}

/**
 * Bóng sống. Thứ tự: đổi người → hành động của người chơi (mất bóng khi xoay / chuyền / sút, hoặc
 * xoạc (A) / giữ D để áp sát và tắc đứng khi không có bóng — phạm lỗi thì sang bóng chết ngay) →
 * di chuyển cầu thủ → bóng (dính chân
 * hoặc vật lý) → bóng ra ngoài / bàn thắng → bắt bóng tự do.
 * Cầu thủ không do người chơi điều khiển theo AI: người có bóng sút/chuyền/rê (`ai/player.ts`), người
 * áp sát tắc bóng đứng, những người khác di chuyển theo AI đội (`ai/team.ts`).
 */
function stepPlay(
  state: MatchState,
  inputs: TeamInputs,
  pressedBy: Pressed,
  tick: number,
): MatchState {
  let { ball, rng, kickLock, ballOwnerId, shots } = state;
  // Mỗi đội người có trạng thái nạp lực/người đang cầm riêng; sửa tại chỗ trên bản sao.
  const controlledId = { ...state.controlledId };
  const shotChargeTicks = { ...state.shotChargeTicks };
  const passCharge = { ...state.passCharge };
  const aerialPending = { ...state.aerialPending };
  const aerialSwitched = { ...state.aerialSwitched };
  let firstTouch = state.firstTouch;
  let { lastShot, lastTouchTeam, lastTackle } = state;
  const byId = (id: string) => state.players.find((p) => p.id === id);
  const lock = (playerId: string) => ({ playerId, untilTick: tick + KICK_LOCK_TICKS });
  const tackleRecovery = Object.fromEntries(
    Object.entries(state.tackleRecovery).filter(([, until]) => until > tick),
  );
  const standTackleCooldown = Object.fromEntries(
    Object.entries(state.standTackleCooldown).filter(([, until]) => until > tick),
  );
  const standTackle = Object.fromEntries(
    Object.entries(state.standTackle).filter(
      ([, st]) => tick <= st.startTick + STAND_TACKLE_WINDUP_TICKS,
    ),
  );
  const skillCooldown = Object.fromEntries(
    Object.entries(state.skillCooldown).filter(([, until]) => until > tick),
  );
  let skill = state.skill?.playerId === ballOwnerId ? state.skill : null;
  // Giữa chừng động tác hỏng: bóng văng về hướng ra, thành bóng tự do.
  const failing = skill?.fail && skillProgress(skill, tick) >= SKILL_FAIL_AT ? skill : null;
  if (failing || (skill && skillProgress(skill, tick) >= 1)) skill = null;
  if (state.skill && !skill) skillCooldown[state.skill.playerId] = tick + SKILL_COOLDOWN_TICKS;
  const trySkill = (p: PlayerState, move: Vec2) => {
    if (skill || firstTouch || skillCooldown[p.id] !== undefined || p.position === 'GK') return;
    const started = startSkill(p, move, state.players, tick, rng);
    if (started) ({ skill, rng } = started);
  };
  let slidingId: string | null = null;
  let { windup, passReceiver, backPass } = state;
  const humanTeams = state.humans;
  // F4: cú đẩy/kéo bóng chỉ là chỗ bóng nằm giữa hai tick. Mọi xử lý trong tick (tắc, xoạc, chuyền,
  // sút, AI) tính với bóng sát chân nên không mất bóng nhiều hơn; bước 4 đặt lại bóng theo cú chạm.
  const touching = state.dribbleTouch ? byId(state.dribbleTouch.playerId) : undefined;
  if (touching && touching.id === ballOwnerId) ball = dribbleBall(touching);

  if (failing) {
    const loser = byId(failing.playerId)!;
    ball = { ...ball, vel: add(loser.vel, scale(failing.dir, SKILL_FAIL_SPEED)) };
    ballOwnerId = null;
    kickLock = lock(loser.id);
    backPass = null;
  }

  // 0. Thủ môn lấy đà xong: bóng rời tay/chân (đội người chơi: đổi sang người nhận, người đó chạy đón).
  if (windup && ballOwnerId !== windup.playerId) windup = null;
  if (windup && tick >= windup.releaseTick) {
    const keeper = byId(windup.playerId)!;
    const kick = releaseWindup(state, state.players, windup, ball.pos, rng, tick);
    ({ ball, rng } = kick);
    ballOwnerId = null;
    kickLock = lock(keeper.id);
    if (kick.receiver) {
      // Thủ môn đội người chơi ném/phát cho đồng đội: người chơi điều khiển luôn người nhận.
      if (isHuman(state, keeper.team)) controlledId[keeper.team] = kick.receiver.playerId;
      passReceiver = receiverOf(keeper.team, kick.receiver);
    }
    if (kick.shot) shots = addShot(shots, keeper.team, keeper);
    lastShot = shotFrom(kick.shot, keeper.team, tick);
    windup = null;
    backPass = null;
  }

  // 1. Đổi người: nút đổi người, hoặc J khi người đang điều khiển không có bóng.
  for (const team of humanTeams) {
    if (
      ballOwnerId !== controlledId[team] &&
      (pressedBy(team, 'switch') || pressedBy(team, 'pass'))
    ) {
      const carrier = ballOwnerId === null ? undefined : byId(ballOwnerId);
      // Đối thủ dẫn bóng: chọn người chắn trước mặt họ, không chọn người đã bị vượt qua (5.17).
      controlledId[team] =
        carrier && carrier.team !== team
          ? chooseDefensiveSwitchTarget(
              state.players,
              team,
              carrier,
              ownGoalOf(team, state.half),
              controlledId[team],
            )
          : chooseSwitchTarget(state.players, team, ball.pos, controlledId[team]);
    }
  }

  // 1b. Bóng bổng đang bay: tự đổi sang người đội gần điểm rơi (hoặc người nhận dự kiến), một lần mỗi đường bóng.
  for (const team of humanTeams) {
    if (ballOwnerId !== null || (ball.z < 0.15 && Math.abs(ball.vz) < 1)) {
      aerialSwitched[team] = false;
      continue;
    }
    const input = inputs[team];
    const busy =
      input.switch ||
      input.shoot ||
      pressedBy(team, 'pass') ||
      shotChargeTicks[team] > 0 ||
      passCharge[team] !== null ||
      aerialPending[team] !== null;
    if (aerialSwitched[team] || busy || windup) continue;
    const land = aerialLanding(ball);
    if (!land) continue;
    aerialSwitched[team] = true;
    const cur = byId(controlledId[team]);
    const recv = passReceiver[team]?.playerId;
    const target = recv
      ? byId(recv)
      : state.players
          .filter((p) => p.team === team && p.position !== 'GK')
          .reduce<PlayerState | undefined>(
            (b, p) => (!b || length(sub(p.pos, land)) < length(sub(b.pos, land)) ? p : b),
            undefined,
          );
    if (
      target &&
      target.id !== cur?.id &&
      (!cur ||
        recv ||
        length(sub(target.pos, land)) + AERIAL_SWITCH_MARGIN < length(sub(cur.pos, land)))
    ) {
      controlledId[team] = target.id;
    }
  }

  // Thủ môn đang ôm bóng thì không ai tranh được (người chơi lẫn máy).
  const keeperHoldsNow = () => {
    const holder = ballOwnerId === null ? undefined : byId(ballOwnerId);
    return holder !== undefined && isKeeperHandling(holder, state.half, backPass);
  };

  // 2. Hành động của người dẫn bóng do người chơi điều khiển (lần lượt từng đội người).
  const humanBefore = humansOf(state, controlledId);
  const shotCharge = shotChargeTicks;
  const passCharges = passCharge;
  // Hai đội người cùng tranh một tick: đổi lượt ai xử trước theo tick chẵn/lẻ để đội nhà không luôn thắng.
  const actOrder = tick % 2 === 1 ? [...humanTeams].reverse() : humanTeams;
  for (const team of actOrder) {
    const input = inputs[team];
    const pressed = (b: Button) => pressedBy(team, b);
    const keeperHolds = keeperHoldsNow();
    const myId = humanBefore[team];
    const me = myId === null ? undefined : byId(myId);
    let shotChargeTicks = shotCharge[team];
    let passCharge = passCharges[team];
    const pend = aerialPending[team];
    if (pend && (ballOwnerId !== null || tick > pend.untilTick || pend.playerId !== myId)) {
      aerialPending[team] = null;
    }
    if (me && ballOwnerId === me.id && !windup) {
      aerialPending[team] = null;
      // S/A/W: bấm bắt đầu nạp lực chuyền/chọc khe, giữ thì lực tăng, nhả mới đá (đang nạp sút thì bỏ
      // qua). Thủ môn ôm bóng không chọc khe.
      const canStart = !passCharge && shotChargeTicks === 0;
      const startThrough = canStart && !keeperHolds && pressed('through');
      const startKind: PassKind | null = !canStart
        ? null
        : startThrough
          ? input.modifier
            ? 'lob'
            : 'ground'
          : pressed('pass')
            ? 'ground'
            : pressed('lob')
              ? 'lob'
              : null;
      const holding =
        passCharge !== null &&
        input[passCharge.through ? 'through' : passCharge.kind === 'ground' ? 'pass' : 'lob'];
      const moveDir = length(input.move) > 0 ? normalize(input.move) : null;
      const releasedShot = !input.shoot && shotChargeTicks > 0;
      const hold = state.actionDeadline[team];
      // Shift khi đang dẫn: động tác kỹ thuật (thiếu sao thì không có gì xảy ra).
      if (pressed('adjust') && !passCharge && shotChargeTicks === 0) trySkill(me, input.move);
      const turnSafe =
        skill !== null ||
        (skillCooldown[me.id] ?? 0) - tick > SKILL_COOLDOWN_TICKS - SKILL_GRACE_TICKS;
      const holdExpired =
        keeperHolds &&
        hold?.kind === 'keeper_hold' &&
        hold.playerId === me.id &&
        tick >= hold.deadlineTick;
      // Ôm bóng quá hạn: tự phát bóng như thủ môn AI (chuyền cho người trống nhất, không có thì phát dài).
      const forced = holdExpired
        ? decideCarrier({
            carrier: me,
            players: state.players,
            half: state.half,
            heldTicks: KEEPER_HOLD_MAX_TICKS,
            minHoldTicks: 0,
          })
        : null;
      if (forced && forced.type !== 'dribble') {
        const style = forced.type === 'pass' && forced.kind === 'ground' ? 'throw' : 'kick';
        windup = startWindup(me.id, tick, style, forced);
        shotChargeTicks = 0;
        passCharge = null;
      } else if (keeperHolds && !passCharge && pressed('through')) {
        // W: thả bóng xuống chân. backPass = đội mình → thủ môn không cầm tay lại tới khi người khác chạm.
        backPass = me.team;
        shotChargeTicks = 0;
      } else if (
        !keeperHolds &&
        !turnSafe &&
        losesBallOnTurn(me, input.move) &&
        (input.sprint || !isPullBack(me.vel, input.move))
      ) {
        // Thủ môn ôm bóng bằng tay thì xoay gắt cũng không tuột. Bấm ngược khi không nước rút là
        // kéo bóng về (F4, bước 4), không tuột.
        // Bóng tuột chân, giữ vận tốc đang chạy.
        ballOwnerId = null;
        kickLock = lock(me.id);
        shotChargeTicks = 0;
        passCharge = null;
        backPass = null;
      } else if (startKind) {
        passCharge = {
          kind: startKind,
          ticks: 1,
          dir: moveDir ?? me.facing,
          through: startThrough,
        };
      } else if (passCharge && holding) {
        passCharge = {
          ...passCharge,
          ticks: Math.min(PASS_FULL_CHARGE_TICKS, passCharge.ticks + 1),
          dir: moveDir ?? passCharge.dir,
        };
      } else if (passCharge) {
        // Chuẩn hoá: độ lớn cần analog chỉ chọn hướng, không làm ngắn đường chuyền vào khoảng trống.
        const dir = moveDir ?? passCharge.dir;
        const power = passPower(passCharge.ticks);
        const { kind } = passCharge;
        if (passCharge.through) {
          const attack = attackSign(me.team, state.half);
          const kick = throughPass(
            state.players,
            asKicker(me),
            ball.pos,
            dir,
            kind,
            attack,
            rng,
            tick,
            power,
          );
          ({ ball, rng } = kick);
          if (kick.receiver) controlledId[team] = kick.receiver.playerId;
          passReceiver = receiverOf(team, kick.receiver);
          ballOwnerId = null;
          kickLock = lock(me.id);
          lastShot = null;
          backPass = kickedBy(me);
        } else if (keeperHolds) {
          // Thủ môn ôm bóng: lấy đà ném (chuyền sệt) / phát bóng (bổng), bóng còn trong tay.
          const style = kind === 'ground' ? 'throw' : 'kick';
          windup = startWindup(me.id, tick, style, { type: 'assisted', kind, dir, power });
        } else {
          const kick = kickPass(state.players, asKicker(me), ball.pos, dir, kind, rng, tick, power);
          rng = kick.rng;
          ball = kick.ball;
          // Đổi ngay sang người nhận như FC Online, không chờ bắt được bóng (5.17); người nhận tự
          // chạy tới chỗ bóng tới.
          if (kick.receiver) controlledId[team] = kick.receiver.playerId;
          passReceiver = receiverOf(team, kick.receiver);
          ballOwnerId = null;
          kickLock = lock(me.id);
          lastShot = null;
          backPass = kickedBy(me);
        }
        shotChargeTicks = 0;
        passCharge = null;
      } else if (input.shoot && (shotChargeTicks > 0 || pressed('shoot'))) {
        // Chỉ nạp lực khi bấm nút sút lúc đang có bóng: giữ nút từ lúc chưa có bóng không thành sút.
        shotChargeTicks += 1;
      } else if (releasedShot) {
        const sign = attackSign(me.team, state.half);
        const power = shotPower(shotChargeTicks);
        ({ ball, rng } = input.finesse
          ? finesseShot(asKicker(me), ball.pos, sign, power, rng, input.move.y)
          : shootBall(asKicker(me), ball.pos, shotTarget(sign, input.move.y), power, rng));
        ballOwnerId = null;
        kickLock = lock(me.id);
        shotChargeTicks = 0;
        shots = addShot(shots, me.team, me);
        lastShot = shotFrom(true, me.team, tick);
        backPass = kickedBy(me);
      }
    } else {
      const wasCharging = shotChargeTicks;
      shotChargeTicks = 0;
      passCharge = null;
      // Đón bóng bổng: bóng tự do đang tới người này (đường chuyền nhắm cho họ, hoặc bóng cao ở gần)
      // thì giữ D = nạp lực (bóng đang ở chân đối thủ thì giữ D vẫn là áp sát/tắc như cũ).
      const aerial =
        me !== undefined &&
        me.position !== 'GK' &&
        !keeperHolds &&
        !windup &&
        ballOwnerId === null &&
        tackleRecovery[me.id] === undefined;
      const incoming =
        aerial &&
        (passReceiver[team]?.playerId === me.id ||
          (ball.z > CONTROL_HEIGHT && length(sub(ball.pos, me.pos)) <= AERIAL_INCOMING_RADIUS));
      // Nút chuyền bổng (A) khi không có bóng = xoạc.
      if (me && !keeperHolds && pressed('lob') && tackleRecovery[me.id] === undefined) {
        const tackle = resolveTackle(state.players, me, ball, ballOwnerId, rng, CONTROL_HEIGHT);
        rng = tackle.rng;
        const { outcome } = tackle;
        const victimId = outcome.type === 'miss' ? null : outcome.victimId;
        const tackleOf = (reaction: 'fall' | 'stumble' | null): MatchState['lastTackle'] => ({
          tick,
          tacklerId: me.id,
          victimId,
          outcome: outcome.type,
          victimReaction: reaction,
        });
        if (outcome.type === 'foul') {
          const victim = byId(outcome.victimId)!;
          const fouled = enterFoul(
            { ...state, tick, rng, input: inputs },
            me,
            victim,
            outcome,
            tick,
          );
          return { ...fouled, lastTackle: tackleOf(null) };
        }
        // Trúng bóng hay hụt đều nằm trượt; trúng bóng thì bóng bật ra, người bị xoạc ngã hoặc vấp.
        slidingId = me.id;
        delete standTackle[me.id];
        tackleRecovery[me.id] = tick + TACKLE_RECOVERY_TICKS;
        let reaction: 'fall' | 'stumble' | null = null;
        if (outcome.type === 'won') {
          ball = pokeBall(me, ball);
          ballOwnerId = null;
          lastTouchTeam = me.team;
          backPass = null;
          if (outcome.victimId !== null) {
            const hit = victimReaction(rng);
            rng = hit.rng;
            reaction = hit.reaction;
            kickLock = lock(outcome.victimId);
            tackleRecovery[outcome.victimId] =
              tick + (reaction === 'fall' ? VICTIM_FALL_TICKS : VICTIM_STUMBLE_TICKS);
          }
        }
        lastTackle = tackleOf(reaction);
      } else if (me && aerial && input.shoot && (wasCharging > 0 || incoming)) {
        shotChargeTicks = wasCharging + 1;
        aerialPending[team] = null;
      } else if (me && aerial && !input.shoot && wasCharging > 0) {
        // Thả D: đánh đầu / sút một chạm xét ở bước 6 khi bóng vào tầm, chờ tối đa AERIAL_PENDING_TICKS.
        aerialPending[team] = {
          playerId: me.id,
          untilTick: tick + AERIAL_PENDING_TICKS,
          power: shotPower(wasCharging),
          aimY: input.move.y,
          finesse: input.finesse,
          dir: length(input.move) > 0 ? normalize(input.move) : null,
        };
      } else if (
        me &&
        !keeperHolds &&
        input.shoot &&
        tackleRecovery[me.id] === undefined &&
        standTackleCooldown[me.id] === undefined
      ) {
        // Giữ D (nút sút) khi không có bóng: bóng vào tầm thì bắt đầu ra chân tắc (kết quả ở bước 2c).
        const carrier = ballOwnerId === null ? undefined : byId(ballOwnerId);
        if (
          standTackle[me.id] === undefined &&
          carrier &&
          carrier.team !== me.team &&
          length(sub(ball.pos, me.pos)) <= standTackleReachFor(me.stats.defending)
        ) {
          standTackle[me.id] = { startTick: tick, dir: normalize(sub(ball.pos, me.pos)) };
        }
      }
    }
    shotCharge[team] = shotChargeTicks;
    passCharges[team] = passCharge;
  }

  // 2b. Người dẫn bóng do AI điều khiển: sút / chuyền, hoặc rê (hướng rê dùng ở bước 3).
  let carrierMove: { id: string; move: Vec2; sprint: boolean } | null = null;
  const aiCarrier =
    state.ai &&
    ballOwnerId !== null &&
    ballOwnerId !== humanBefore.home &&
    ballOwnerId !== humanBefore.away &&
    !windup
      ? byId(ballOwnerId)
      : undefined;
  if (aiCarrier) {
    const profile = aiProfile(state, aiCarrier.team);
    const action = decideCarrier({
      carrier: aiCarrier,
      players: state.players,
      half: state.half,
      heldTicks: ballOwnerId === state.ballOwnerId ? tick - state.ownerSinceTick : 0,
      minHoldTicks: AI_MIN_HOLD_TICKS,
      // Roll cố định theo lượt cầm bóng (không tiêu rng) để người cầm đã xoay người tạt thì không đổi ý.
      crossRoll: nextFloat(
        seedRng(state.ownerSinceTick * 31 + state.players.indexOf(aiCarrier)),
      )[0],
      crossRate: profile.crossRate,
    });
    const aim = action.type === 'dribble' ? null : kickAim(aiCarrier, action);
    if (action.type === 'dribble') {
      carrierMove = { id: aiCarrier.id, move: action.move, sprint: action.sprint };
      const index = state.players.indexOf(aiCarrier);
      const trick = aiSkillMove(aiCarrier, index, state.players, state.ownerSinceTick);
      if (trick) trySkill(aiCarrier, trick);
    } else if (aim && !isKeeperHandling(aiCarrier, state.half, backPass)) {
      // Hướng đá lệch quá xa hướng mặt (chuyền về sau): xoay người trước, tick sau mới đá.
      carrierMove = { id: aiCarrier.id, move: scale(aim, AI_TURN_MOVE), sprint: false };
    } else {
      if (isKeeperHandling(aiCarrier, state.half, backPass)) {
        const style = action.type === 'pass' && action.kind === 'ground' ? 'throw' : 'kick';
        windup = startWindup(aiCarrier.id, tick, style, action);
      } else {
        const kick = performKick(aiCarrier, ball.pos, action, rng, profile);
        rng = kick.rng;
        ball = kick.ball;
        passReceiver = receiverOf(aiCarrier.team, aiReceiver(action, aiCarrier.pos, tick));
        ballOwnerId = null;
        kickLock = lock(aiCarrier.id);
        if (kick.shot) shots = addShot(shots, aiCarrier.team, aiCarrier);
        lastShot = shotFrom(kick.shot, aiCarrier.team, tick);
        backPass = kickedBy(aiCarrier);
      }
    }
  }

  // 2c. Tắc bóng đứng (F1): chốt kết quả những cú đã ra chân đủ WINDUP (người chơi bấm D ở bước 2, người
  // áp sát AI bắt đầu ở dưới), rồi người áp sát AI bắt đầu ra chân khi bóng vào tầm (không tắc từ phía
  // sau, không tắc thủ môn đang ôm bóng, và đội có người chơi thì đồng đội máy không tự tắc — F5).
  for (const [tacklerId, st] of Object.entries(standTackle)) {
    if (tick < st.startTick + STAND_TACKLE_WINDUP_TICKS) continue;
    delete standTackle[tacklerId];
    const tackler = byId(tacklerId);
    if (!tackler || tackleRecovery[tacklerId] !== undefined) continue;
    const dodger = skill && byId(skill.playerId);
    const dodged =
      skill && dodger && dodger.team !== tackler.team
        ? skillBeatsTackle(skill, dodger, tackler, tick)
        : false;
    const tackle = dodged
      ? { outcome: { type: 'failed' } as const, rng }
      : resolveStandTackle(state.players, tackler, st.dir, ball, ballOwnerId, rng);
    rng = tackle.rng;
    const { outcome } = tackle;
    if (outcome.type === 'foul') {
      return enterFoul(
        { ...state, tick, rng, shots, input: inputs, standTackle: {} },
        tackler,
        byId(outcome.victimId)!,
        outcome,
        tick,
      );
    }
    if (outcome.type === 'won') {
      ballOwnerId = tackler.id;
      kickLock = lock(outcome.victimId!);
      carrierMove = null;
      if (tackler.id === humanBefore[tackler.team]) controlledId[tackler.team] = tackler.id;
    } else if (outcome.type === 'failed') {
      standTackleCooldown[tackler.id] =
        tick +
        (tackler.id === humanBefore[tackler.team]
          ? STAND_TACKLE_COOLDOWN_TICKS
          : AI_STAND_TACKLE_COOLDOWN_TICKS + aiProfile(state, tackler.team).reactionDelayTicks);
    }
  }
  const owned = state.ai && ballOwnerId !== null ? byId(ballOwnerId) : undefined;
  const victim = owned && !isKeeperHandling(owned, state.half, backPass) ? owned : undefined;
  const defendingPlan = victim ? state.ai?.[other(victim.team)]?.plan : undefined;
  const presserId = defendingPlan
    ? Object.entries(defendingPlan.roles).find(([, role]) => role === 'press')?.[0]
    : undefined;
  const presser = presserId === undefined ? undefined : byId(presserId);
  if (
    victim &&
    presser &&
    (state.autopilot || !isHuman(state, presser.team)) &&
    standTackle[presser.id] === undefined &&
    presser.id !== kickLock?.playerId &&
    tackleRecovery[presser.id] === undefined &&
    standTackleCooldown[presser.id] === undefined &&
    !isFromBehind(presser, victim) &&
    length(sub(ball.pos, presser.pos)) <= standTackleReachFor(presser.stats.defending)
  ) {
    standTackle[presser.id] = { startTick: tick, dir: normalize(sub(ball.pos, presser.pos)) };
  }
  const human = humansOf(state, controlledId);

  // Giữ D khi đối phương dẫn bóng: tự chạy tới điểm chắn giữa người đó và khung thành nhà,
  // hướng bấm cộng thêm để chỉnh.
  const opponentOwner =
    ballOwnerId === null ? undefined : state.players.find((p) => p.id === ballOwnerId);
  const controlledMove = (p: PlayerState): Vec2 => {
    const input = inputs[p.team];
    if (!input.shoot || !opponentOwner || opponentOwner.team === p.team) return input.move;
    const spot = goalSidePoint(opponentOwner.pos, p.team, state.half, CONTAIN_DIST);
    const auto = arrive(p, spot, false).move;
    return clampLength(add(auto, scale(input.move, CONTAIN_STEER_WEIGHT)), 1);
  };

  // 3. Di chuyển cầu thủ: người chơi theo input, người khác theo AI đội. Người đang trượt/đứng dậy
  // sau cú xoạc hụt không điều khiển được.
  const { ai, moveOf } = runTeamAi(state, state.players, ball, ballOwnerId, null, human, tick);
  // Thủ môn AI đã phản ứng với cú sút của đối phương thì lao người về điểm cắt đường bóng.
  const shot = lastShot;
  const reacted = (gk: PlayerState) =>
    shot !== null &&
    shot.team !== gk.team &&
    tick - shot.tick >= keeperReactionTicks(gk.stats.reflexes);
  const diving = (p: PlayerState) => {
    if (!state.ai || p.position !== 'GK' || ballOwnerId !== null) return null;
    // Phạt đền đoán sai hướng: lao ngay về phía đã đoán.
    if (shot?.keeperGuess && shot.team !== p.team) return shot.keeperGuess;
    return reacted(p) ? diveTarget(p, ball, state.half) : null;
  };
  // Người nhận đường chuyền tự chạy theo đường bóng thật tới chỗ đón, tới khi có người giữ bóng.
  // Đường chuyền đội người chơi: thôi khi người chơi đổi sang điều khiển người khác.
  const pending = passReceiver.home ?? passReceiver.away;
  const pendingTeam = pending ? byId(pending.playerId)?.team : undefined;
  if (
    pending &&
    (ballOwnerId !== null ||
      tick > pending.untilTick ||
      (pendingTeam !== undefined &&
        human[pendingTeam] !== null &&
        pending.playerId !== human[pendingTeam]))
  ) {
    passReceiver = noReceivers();
  }
  const receiving = passReceiver.home ?? passReceiver.away;
  // Đang đỡ bóng: người giữ bóng giảm tốc.
  const calm = (p: PlayerState, move: Vec2): Vec2 =>
    firstTouch?.playerId === p.id && ballOwnerId === p.id ? scale(move, RECEIVE_MOVE_SCALE) : move;
  let players = separatePlayers(
    state.players.map((p) => {
      if (p.id === slidingId) return slideStep(slideTackle(p));
      if (tackleRecovery[p.id] !== undefined) return slideStep(p);
      const lunge = standTackle[p.id];
      if (lunge) {
        // Ra chân tắc đứng: bước nhẹ theo hướng tắc, mặt quay theo hướng đó.
        return { ...stepPlayer(p, scale(lunge.dir, STAND_TACKLE_LUNGE), false), facing: lunge.dir };
      }
      if (p.id === windup?.playerId) {
        // Lấy đà: quay mặt về hướng ném/phát (render làm mượt).
        const k = windup.kick;
        const d = k.type === 'assisted' ? k.dir : sub(k.type === 'shoot' ? k.target : k.to, p.pos);
        const stopped = stepPlayer(p, ZERO, false);
        return length(d) > 0 ? { ...stopped, facing: normalize(d) } : stopped;
      }
      if (p.id === receiving?.playerId) {
        const m = arrive(p, interceptPoint(ball, p, CONTROL_HEIGHT), true);
        return stepPlayer(p, m.move, m.sprint);
      }
      if (skill?.playerId === p.id && ballOwnerId === p.id) return skillStep(p, skill, tick);
      if (p.id === human[p.team])
        return stepPlayer(p, calm(p, controlledMove(p)), inputs[p.team].sprint);
      if (p.id === carrierMove?.id) {
        return stepPlayer(p, calm(p, carrierMove.move), carrierMove.sprint);
      }
      const dive = diving(p);
      if (dive) return diveStep(p, dive);
      const m = moveOf(p);
      const moved = stepPlayer(p, calm(p, m.move), m.sprint);
      return p.position === 'GK' && ballOwnerId !== p.id && p.id !== human[p.team]
        ? keeperFacing(moved, ball.pos, state.half)
        : moved;
    }),
  );

  // Thủ môn ôm bóng bằng tay không rời được vòng cấm nhà (muốn ra thì bấm W thả bóng xuống chân).
  if (keeperHoldsNow()) {
    players = players.map((p) =>
      p.id === ballOwnerId ? { ...p, pos: clampToOwnPenaltyArea(p.pos, p.team, state.half) } : p,
    );
  }

  // 3b. Thủ môn đội phòng ngự chạm được cú sút đang bay: trong tầm với (đã phản ứng) hoặc trúng
  // người (chưa kịp phản ứng) → bắt dính hoặc đẩy ra, tuỳ bóng trúng tay, thân hay chân.
  const keeper = shot && players.find((p) => p.position === 'GK' && p.team !== shot.team);
  if (keeper && ballOwnerId === null && ball.z <= GK_REACH_HEIGHT) {
    const ready = reacted(keeper);
    if (length(sub(ball.pos, keeper.pos)) <= keeperReach(keeper, ball, ready)) {
      const [roll, afterRoll] = nextFloat(rng);
      rng = afterRoll;
      lastShot = null;
      const save =
        roll < keeperSaveChance(keeper.stats.reflexes)
          ? resolveSave(keeper, ball, rng, state.half, keeperContact(keeper, ball, ready))
          : null;
      if (save) {
        rng = save.rng;
        lastTouchTeam = keeper.team;
        backPass = null;
      }
      if (!save) {
        // Bị đánh bại: bóng đi qua, thủ môn không chạm lại kịp.
        kickLock = lock(keeper.id);
      } else if (save.outcome === 'catch') {
        ballOwnerId = keeper.id;
        kickLock = null;
        // Ôm bóng quay mặt ra sân để bóng không lọt qua vạch.
        const facing = vec2(attackSign(keeper.team, state.half), 0);
        players = players.map((p) => (p.id === keeper.id ? { ...p, facing } : p));
        if (isHuman(state, keeper.team)) controlledId[keeper.team] = keeper.id;
      } else {
        ball = save.ball;
        kickLock = lock(keeper.id);
      }
    }
  }

  // 4. Bóng: dính chân người dẫn, hoặc chạy vật lý.
  const attackingPlusX: TeamSide = attackSign('home', state.half) === 1 ? 'home' : 'away';
  const owner = ballOwnerId === null ? undefined : players.find((p) => p.id === ballOwnerId);
  let event: BallEvent | null;
  let dribbleTouch: MatchState['dribbleTouch'] = null;
  if (owner) {
    let dribbled = dribbleBall(owner);
    const age = firstTouch ? tick - firstTouch.startTick : RECEIVE_TICKS;
    if (firstTouch && firstTouch.playerId === owner.id && age < RECEIVE_TICKS) {
      // Đỡ bóng: ease-out từ chỗ chạm về điểm dẫn bóng, bóng hạ dần xuống cỏ.
      const left = 1 - age / RECEIVE_TICKS;
      const a = 1 - left * left;
      dribbled = {
        ...dribbled,
        pos: add(scale(firstTouch.from.pos, 1 - a), scale(dribbled.pos, a)),
        z: firstTouch.from.z * (1 - a),
      };
    } else {
      firstTouch = null;
      // Đẩy / kéo bóng khi đổi hướng (F4): chỉ khi đã giữ bóng từ tick trước.
      if (skill?.playerId === owner.id) {
        dribbled = skillBall(owner, skill, tick);
      } else if (state.ballOwnerId === owner.id && !isKeeperHandling(owner, state.half, backPass)) {
        const move =
          owner.id === human[owner.team]
            ? inputs[owner.team].move
            : owner.id === carrierMove?.id
              ? carrierMove.move
              : ZERO;
        const prev = state.dribbleTouch?.playerId === owner.id ? state.dribbleTouch : null;
        dribbleTouch = startTouch(byId(owner.id)!, move, state.ball, prev, tick);
        const touched = dribbleTouch && touchBall(owner, dribbleTouch, tick);
        // Cú chạm đưa bóng ra ngoài vạch thì thôi, giữ bóng sát chân như cũ.
        if (touched && !exitEvent(ball, touched, attackingPlusX)) dribbled = touched;
        else dribbleTouch = null;
      }
    }
    event = exitEvent(ball, dribbled, attackingPlusX);
    ball = dribbled;
  } else {
    ballOwnerId = null;
    const result = stepBall(ball, attackingPlusX);
    ball = result.ball;
    event = result.events[0] ?? null;
  }

  const played: MatchState = {
    ...state,
    tick,
    rng,
    ball,
    players,
    ballOwnerId,
    dribbleTouch,
    skill: skill?.playerId === ballOwnerId ? skill : null,
    skillCooldown,
    kickLock,
    shotChargeTicks,
    passCharge,
    aerialPending,
    aerialSwitched,
    firstTouch,
    controlledId,
    windup,
    passReceiver,
    backPass,
    tackleRecovery,
    lastTackle,
    standTackleCooldown,
    standTackle,
    shots,
    lastShot,
    lastTouchTeam,
    input: inputs,
    ai,
  };

  // 5. Bóng ra ngoài hoặc vào lưới → bóng chết. `touch`: đội chạm bóng cuối.
  const exitPlay = (e: BallEvent, touch: TeamSide): MatchState => {
    if (e.type === 'goal') {
      const scored: MatchState = {
        ...played,
        lastTouchTeam: touch,
        score: { ...state.score, [e.team]: state.score[e.team] + 1 },
        stoppage: { ...state.stoppage, goals: state.stoppage.goals + 1 },
      };
      const kickoff: RestartPlan = { type: 'kickoff', team: other(e.team), spot: ZERO };
      if (state.shootout) return enterKickoff(scored, kickoff.team, tick);
      return enterPause(scored, kickoff, tick, GOAL_PAUSE_TICKS);
    }
    const out: MatchState = { ...played, lastTouchTeam: touch };
    return enterDeadBall(out, players, decideRestart(e, touch, state.half), tick, OUT_HOLD_TICKS);
  };
  if (event) return exitPlay(event, lastTouchTeam);

  // 6. Bắt bóng tự do.
  if (!owner) {
    if (kickLock && tick >= kickLock.untilTick) kickLock = null;
    const down = (p: PlayerState) => tackleRecovery[p.id] !== undefined;
    // Vừa có cú đánh đầu / móc bóng: chờ hết khoá rồi mới ai đó chạm bóng bổng tiếp, không thì
    // hai người sát bóng đánh đầu qua lại mỗi tick (review Fable V1).
    const aerialLocked = kickLock?.touch !== undefined;
    // Người vừa thực hiện tình huống cố định mà do máy điều khiển thì né bóng (không tự gây lỗi chạm
    // hai lần); người chơi đang cầm người đó mà chạm thì bị phạt.
    const rt = state.restartToucher;
    const shunned = rt !== null && rt !== human.home && rt !== human.away ? rt : null;
    // Đội có người chơi (kể cả đồng đội máy) không tự đánh đầu: chỉ người đang điều khiển đánh đầu /
    // sút một chạm theo lệnh thả D (aerialPending); móc bóng (volley) khi đang giữ D nạp lực.
    // Chỉ đội máy và chế độ autopilot (human[team] === null) mới tự đánh đầu.
    const aerialOk = (p: PlayerState) =>
      !aerialLocked && p.id !== kickLock?.playerId && p.id !== shunned && human[p.team] === null;
    // Người chơi đang nạp lực đón bóng / giữ lệnh chờ thì không tự bắt dính bóng bằng chân.
    const holdsKick = (p: PlayerState) =>
      p.id === human[p.team] &&
      (shotChargeTicks[p.team] > 0 || aerialPending[p.team]?.playerId === p.id);
    // Bóng bổng ngang hông–vai sát cầu thủ tấn công giỏi trong vòng cấm: có thể móc bóng.
    const volley = tryScissor(
      players,
      state.players,
      ball,
      state.ball,
      state.half,
      (p) =>
        (aerialOk(p) ||
          (p.id === human[p.team] && shotChargeTicks[p.team] > 0 && inputs[p.team].shoot)) &&
        !aerialLocked &&
        p.id !== kickLock?.playerId &&
        p.id !== shunned &&
        !down(p) &&
        p.position !== 'GK',
      rng,
    );
    rng = volley.rng;
    if (volley.kicker) {
      const k = volley.kicker;
      return {
        ...played,
        rng,
        backPass: null,
        ball: volley.ball,
        kickLock: { ...lock(k.id), touch: 'scissor' },
        passReceiver: noReceivers(),
        lastTouchTeam: k.team,
        shots: addShot(shots, k.team),
        lastShot: shotFrom(true, k.team, tick),
      };
    }
    const up = players.filter((p) => !down(p) && p.id !== shunned);
    // Bóng bổng quá tầm chân: thủ môn trong vòng cấm nhà bắt dính, không thì đánh đầu.
    // Cú sút thì đã xét cản phá ở 3b (bắt / đẩy / bị đánh bại), không bắt lại ở đây.
    const claim = lastShot
      ? null
      : keeperClaim(up, ball, state.half, kickLock?.playerId ?? null, backPass);
    const header = claim ? null : tryHeader(up, ball, state.half, aerialOk, rng);
    if (header) {
      const h = header.header;
      return {
        ...played,
        rng: header.rng,
        backPass: null,
        ball: header.ball,
        kickLock: { ...lock(h.id), touch: 'header' },
        passReceiver: noReceivers(),
        lastTouchTeam: h.team,
        shots: header.shot ? addShot(shots, h.team) : shots,
        lastShot: shotFrom(header.shot, h.team, tick),
      };
    }
    // Lệnh chờ của người chơi (đã thả D): bóng vào tầm đầu → đánh đầu; vào tầm chân → sút một chạm.
    for (const team of humanTeams) {
      const pend = aerialPending[team];
      const p = pend && up.find((q) => q.id === pend.playerId);
      if (!pend || !p || claim || aerialLocked || p.id === kickLock?.playerId) continue;
      const sign = attackSign(p.team, state.half);
      if (ball.z > CONTROL_HEIGHT) {
        const hk = headerKick(p, ball, state.half, rng, pend);
        if (!hk) continue;
        aerialPending[team] = null;
        return {
          ...played,
          rng: hk.rng,
          backPass: null,
          ball: hk.ball,
          kickLock: { ...lock(p.id), touch: 'header' },
          passReceiver: noReceivers(),
          lastTouchTeam: p.team,
          shots: hk.shot ? addShot(shots, p.team) : shots,
          lastShot: shotFrom(hk.shot, p.team, tick),
        };
      }
      if (
        length(sub(ball.pos, p.pos)) <=
        controlRadiusAt(p.stats.dribbling, length(sub(ball.vel, p.vel)))
      ) {
        aerialPending[team] = null;
        const kick = pend.finesse
          ? finesseShot(asKicker(p), ball.pos, sign, pend.power, rng, pend.aimY)
          : shootBall(asKicker(p), ball.pos, shotTarget(sign, pend.aimY), pend.power, rng);
        return {
          ...played,
          rng: kick.rng,
          backPass: kickedBy(p),
          ball: { ...kick.ball, z: ball.z },
          kickLock: lock(p.id),
          passReceiver: noReceivers(),
          lastTouchTeam: p.team,
          shots: addShot(shots, p.team),
          lastShot: shotFrom(true, p.team, tick),
        };
      }
    }
    // F6: bóng đang rơi ngang ngực mà không ai đánh đầu thì đỡ ngực/đùi (không áp cho cú sút).
    const chest = !lastShot && ball.vz <= 0 && ball.z > CONTROL_HEIGHT && ball.z <= CHEST_MAX_Z;
    const capturer = claim
      ? claim.id
      : findCapturer(
          up.filter((p) => !holdsKick(p) && !(chest && p.position === 'GK')),
          chest ? { ...ball, z: CONTROL_HEIGHT } : ball,
          kickLock?.playerId ?? null,
        );
    // Không ai khống chế được mà bóng đập vào thân một người (hàng rào, bóng quá nhanh): bật ra.
    const block =
      capturer === null ? bodyBlock(up, state.ball, ball, kickLock?.playerId ?? null) : null;
    if (block) {
      ball = block.ball;
      kickLock = lock(block.player.id);
      lastTouchTeam = block.player.team;
      lastShot = null;
    }
    let captured = capturer === null ? undefined : players.find((p) => p.id === capturer);
    // Bóng lao nhanh có thể chạm chân bật ra thay vì dính (chỉ gieo khi đủ nhanh để bóng chậm
    // không làm lệch chuỗi ngẫu nhiên). Thủ môn bắt bằng tay thì không.
    const relVel = captured ? sub(ball.vel, captured.vel) : null;
    if (!claim && captured && relVel && length(relVel) > MISCONTROL_SPEED_RANGE[0]) {
      const [roll, afterRoll] = nextFloat(rng);
      rng = afterRoll;
      if (roll < miscontrolChance(captured.stats.dribbling, length(relVel))) {
        ball = {
          pos: ball.pos,
          z: ball.z,
          vz: ball.vz,
          vel: add(captured.vel, scale(relVel, MISCONTROL_KEEP_VEL)),
        };
        kickLock = lock(captured.id);
        lastTouchTeam = captured.team;
        lastShot = null;
        captured = undefined;
      }
    }
    if (captured) {
      const dribbled = dribbleBall(captured);
      // Khống chế bóng sát vạch khi quay mặt ra ngoài: bóng dính chân đã nằm ngoài vạch → bóng chết
      // ngay (không xét ở đây thì tick sau bóng "đã ở ngoài" nên không bao giờ sinh sự kiện nữa).
      const trapOut = exitEvent(ball, dribbled, attackingPlusX);
      if (trapOut) return exitPlay(trapOut, captured.team);
      ballOwnerId = captured.id;
      lastShot = null;
      if (claim) {
        ball = dribbled;
      } else {
        // Đỡ bóng mượt: bóng ở nguyên chỗ chạm, các tick sau nội suy về điểm dẫn bóng (bước 4).
        firstTouch = {
          playerId: captured.id,
          startTick: tick,
          from: { pos: ball.pos, z: ball.z },
          foot: kickFoot(captured, ball.pos, captured.facing),
          height: ball.z,
        };
        ball = { pos: ball.pos, z: ball.z, vel: captured.vel, vz: 0 };
      }
      if (isHuman(state, captured.team)) controlledId[captured.team] = captured.id;
    }
  }
  const holder = ballOwnerId === null ? undefined : players.find((p) => p.id === ballOwnerId);
  // Bóng chuyền về chỉ cấm tay thủ môn nhận nó; người khác nhận bóng thì hết.
  if (holder && !(holder.position === 'GK' && holder.team === backPass)) backPass = null;

  return {
    ...played,
    rng,
    backPass,
    ball,
    ballOwnerId,
    firstTouch,
    ownerSinceTick: ballOwnerId === state.ballOwnerId ? state.ownerSinceTick : tick,
    kickLock,
    controlledId,
    passReceiver: ballOwnerId === null ? passReceiver : noReceivers(),
    lastTouchTeam: holder ? holder.team : lastTouchTeam,
    lastShot,
  };
}

/** Phạm lỗi: rút thẻ (nếu có), người bị đỏ rời sân, đặt bóng đá phạt/phạt đền cho đội bị phạm lỗi. */
function enterFoul(
  state: MatchState,
  tackler: PlayerState,
  victim: PlayerState,
  foul: { fromBehind: boolean; rough: boolean },
  tick: number,
): MatchState {
  const judged = judgeFoul(foul, tackler, victim, state.half, state.bookings, tick, state.rng);
  const players = state.players.filter((p) => p.id !== judged.sentOffId);
  const booked: MatchState = {
    ...state,
    rng: judged.rng,
    players,
    bookings: judged.bookings,
    lastTouchTeam: victim.team,
  };
  if (state.shootout) return enterDeadBall(booked, players, judged.plan, tick, 0);
  return enterPause(booked, judged.plan, tick, FOUL_PAUSE_TICKS);
}
