import type {
  Foot,
  Difficulty,
  Formation,
  MatchPlayerSetup,
  MatchTeamSetup,
  PlayerStats,
  Position,
  SquadSlot,
} from '@pitch/shared';
import type { TeamAiState } from './ai/team';
import type { Vec2 } from './math/vec2';
import type { RestartPlan } from './rules/restarts';
import type { RngState } from './rng';

export type TeamSide = 'home' | 'away';

export interface MatchSetup {
  home: MatchTeamSetup;
  away: MatchTeamSetup;
  seed: number;
  difficulty: Difficulty;
  /** Mặc định 180 s (PRD §5). */
  halfLengthSec?: number;
  /** AI điều khiển luôn đội người chơi, bỏ qua input (test cân bằng, E2E). Mặc định tắt. */
  autopilot?: boolean;
  /** Hồ sơ AI của đội người chơi: `proxy` khi chạy cân bằng (task 5.13). Mặc định `teammate`. */
  homeAi?: 'teammate' | 'proxy';
  /** Đội do người chơi điều khiển (PvP: cả hai). Mặc định `['home']`; đội còn lại là máy. */
  humans?: TeamSide[];
}

export interface PlayerState {
  /** `${team}-${slot}`, duy nhất trong trận. */
  id: string;
  team: TeamSide;
  slot: SquadSlot;
  position: Position;
  stats: PlayerStats;
  /** Chân thuận; không có = chân phải (dữ liệu demo, fixture test). */
  foot?: Foot;
  /** Chân nghịch 2–5 sao; không có = 5 (không phạt). */
  weakFoot?: number;
  /** Sao kỹ thuật 1–5; không có = 1 (không làm được động tác nào). */
  skillMoves?: number;
  pos: Vec2;
  vel: Vec2;
  /** Hướng mặt, vector đơn vị. */
  facing: Vec2;
  /** Thể lực 0–100 (%). */
  stamina: number;
}

export interface BallState {
  pos: Vec2;
  vel: Vec2;
  /** Độ cao so với mặt cỏ (m) và vận tốc theo phương đứng (m/s). */
  z: number;
  vz: number;
  /**
   * Xoáy lúc bay (không có = không xoáy), mỗi thành phần khoảng −1…1. `side` > 0: bóng cong sang
   * trái hướng bay (nhìn từ trên, ngược chiều kim đồng hồ). `top` > 0: xoáy lên, bóng cắm xuống;
   * < 0: xoáy ngược, bóng bay lâu. Mất khi chạm đất, cột, lưới hoặc người (`physics/ball.ts`).
   */
  spin?: BallSpin;
}

export interface BallSpin {
  side: number;
  top: number;
}

/**
 * Input của người chơi trong một tick. Nút là trạng thái "đang giữ";
 * sim so với `MatchState.input` (tick trước) để biết lúc bấm và lúc thả (VD: giữ D để nạp lực sút).
 * Tên nút theo nghĩa khi có bóng; phím mặc định kiểu FC Online (PRD §5, DESIGN.md §6.2).
 */
export interface PlayerInput {
  /** Hướng di chuyển (mũi tên), độ dài ≤ 1. */
  move: Vec2;
  /** S: chuyền thấp; không có bóng = đổi người. */
  pass: boolean;
  /** A: chuyền bổng; không có bóng = xoạc. */
  lob: boolean;
  /** D: sút (giữ để nạp lực); không có bóng = áp sát/tắc bóng (task 5.15). */
  shoot: boolean;
  /** E (giữ): chạy nước rút. */
  sprint: boolean;
  /** Nút đổi người riêng (không gắn phím mặc định; dùng cho AI/test). */
  switch: boolean;
  /** W: chọc khe sệt; giữ thêm Q (`modifier`) = chọc khe bổng (task 5.16). */
  through: boolean;
  /** Q (giữ): phím phụ, đổi W thành chọc khe bổng. */
  modifier: boolean;
  /** Z (giữ) khi nhả D: sút xoáy (cong vào góc xa, nhẹ hơn, chính xác hơn). */
  finesse: boolean;
  /**
   * Shift: đang dẫn bóng thì bấm = động tác kỹ thuật theo hướng mũi tên (F21); giữ trong tình huống cố
   * định thì mũi tên dời điểm chạm bóng thay vì xoay hướng ngắm.
   */
  adjust: boolean;
}

/** Đóng băng vì được nhiều state dùng chung tham chiếu. */
export type TeamInputs = Record<TeamSide, PlayerInput>;

export const NO_INPUT: PlayerInput = Object.freeze({
  move: Object.freeze({ x: 0, y: 0 }),
  pass: false,
  lob: false,
  shoot: false,
  sprint: false,
  switch: false,
  through: false,
  modifier: false,
  finesse: false,
  adjust: false,
});

/**
 * Giai đoạn của trận. `kickoff`/`dead_ball`: bóng đặt sẵn chờ thực hiện; `half_time`: chờ người chơi
 * bấm chuyền để đá hiệp 2 (quá `halfTimeEndTick` thì tự đá); `full_time`: hết trận, `step` không làm gì nữa.
 */
export type MatchPhase = 'kickoff' | 'play' | 'dead_ball' | 'half_time' | 'shootout' | 'full_time';

export type RestartType = 'kickoff' | 'throw_in' | 'corner' | 'goal_kick' | 'free_kick' | 'penalty';

export type CardColor = 'yellow' | 'red';

/** Một thẻ phạt. Vàng thứ hai ghi thành hai dòng: một vàng rồi một đỏ. */
export interface Booking {
  playerId: string;
  team: TeamSide;
  card: CardColor;
  tick: number;
}

/** Luân lưu (task 5.12): kết quả từng lượt (true = vào) và lượt đang sút. */
export interface Shootout {
  home: boolean[];
  away: boolean[];
  /** Đội sút trước mỗi vòng. */
  first: TeamSide;
  /** Đội đang sút lượt hiện tại. */
  kicking: TeamSide;
  /** Tick bóng rời chân ở lượt hiện tại; null khi người sút chưa sút. */
  kickTick: number | null;
}

/** Một lượt thay người (task 5.11). */
export interface Substitution {
  team: TeamSide;
  outId: string;
  inId: string;
  tick: number;
}

/** Tình huống bóng chết đang chờ thực hiện. */
/** Ô đứng cố định trong lúc chờ bóng chết. */
export interface WallSlot {
  pos: Vec2;
  facing: Vec2;
}

export interface Restart {
  type: RestartType;
  /** Đội được hưởng. */
  team: TeamSide;
  /** Điểm đặt bóng. */
  spot: Vec2;
  takerId: string;
  /** Tick bắt đầu chờ (đội máy thực hiện sau RESTART_DELAY_TICKS, chờ lâu hơn bị tính bù giờ). */
  startTick: number;
  /**
   * Tick người thực hiện đã đứng trước bóng và chuyển cảnh đã xong (`startTick` + thời gian giữ hình
   * + mở màn, `rules/restarts.ts`): hạn 15 s của người chơi tính từ đây (luật 3). Sim tự tính nên
   * chạy không có phần hiển thị vẫn y hệt; phần hiển thị căn chuyển cảnh theo các hằng số đó.
   */
  readyTick: number;
  /**
   * Hướng ngắm người chơi đã xoay (đá phạt, phạt góc, phát bóng — `rules/setPieceAim.ts`); không có
   * = hướng mặc định `restartFacing`.
   */
  aim?: Vec2;
  /** Điểm chạm trên bóng (đá phạt, phạt góc): x phải, y trên, |contact| ≤ 1; không có = giữa bóng. */
  contact?: Vec2;
  /**
   * Phạt đền của người chơi đã nhả D, đang lấy đà: lực đã nạp, tâm vòng ngắm (toạ độ y sân, trên
   * vạch cuối) và tick bóng rời chân (`rules/setPieceAim.ts`).
   */
  penaltyRunUp?: { power: number; y: number; releaseTick: number };
  /**
   * Ném biên đã nhả nút với lực ≥ THROW_RUNUP_MIN_POWER, đang lấy đà (lùi rồi chạy lại điểm ném):
   * tick bắt đầu, lực, hướng và kiểu ném (S sệt / A bổng) đã chốt (`rules/restarts.ts`).
   */
  throwRunUp?: { startTick: number; power: number; dir: Vec2; kind: 'ground' | 'lob' };
  /**
   * Hàng rào đá phạt (+ thủ môn đứng lệch): ô đứng cố định tới khi bóng được đá (`rules/wall.ts`).
   * Người chơi điều khiển một thành viên hàng rào thì vẫn bị giữ ở ô đó (đơn giản, chấp nhận).
   */
  wall?: Record<string, WallSlot>;
  /** Đá phạt do người thực hiện chạm bóng hai lần (HUD ghi lý do). */
  doubleTouch?: true;
}

/**
 * Cú ném/phát bóng thủ môn đã chọn lúc bắt đầu lấy đà. Đích chuyền tính lại lúc bóng rời đi theo vị
 * trí đồng đội khi đó: `assisted` = người chơi bấm hướng (hỗ trợ chuyền), `pass`/`shoot` = AI.
 */
export type WindupKick =
  | { type: 'assisted'; kind: 'ground' | 'lob'; dir: Vec2; power: number }
  | { type: 'pass'; kind: 'ground' | 'lob'; to: Vec2; targetId: string | null }
  | { type: 'shoot'; target: Vec2; power: number };

/**
 * Thủ môn đang lấy đà ném (`throw`) hoặc phát bóng (`kick`): bóng còn trong tay/chân tới
 * `releaseTick` mới bay đi (để hoạt ảnh kịp vung tay/chân).
 */
export interface Windup {
  playerId: string;
  releaseTick: number;
  style: 'throw' | 'kick';
  kick: WindupKick;
}

/** Người nhận đường chuyền của người chơi: tự chạy tới `point` đón bóng tới `untilTick`. */
export interface PassReceiver {
  playerId: string;
  point: Vec2;
  untilTick: number;
}

/**
 * Hạn chót người chơi phải tự thực hiện (`rules/limits.ts`): thủ môn đang ôm bóng, hoặc mọi tình huống
 * cố định (giao bóng, ném biên, phạt góc, phát bóng, đá phạt, phạt đền, lượt luân lưu). Tới
 * `deadlineTick` mà chưa làm thì máy làm hộ. HUD vẽ đếm ngược trên đầu
 * `playerId` từ `deadlineTick − tick`.
 */
export interface ActionDeadline {
  kind: 'keeper_hold' | RestartType;
  playerId: string;
  deadlineTick: number;
}

/** Thời gian bị mất trong hiệp hiện tại, dùng để tính bù giờ. */
export interface Stoppage {
  /** Số tick chờ thực hiện bóng chết vượt quá thời gian cho phép. */
  overrunTicks: number;
  goals: number;
}

/** Bàn thắng đã ghi (cho màn kết quả). `team` = đội được cộng bàn; phản lưới thì `ownGoal`. */
export interface GoalRecord {
  team: TeamSide;
  /** Người chạm bóng cuối (phản lưới: cầu thủ đội kia); null nếu không xác định. */
  scorerId: string | null;
  assistId: string | null;
  ownGoal: boolean;
  tick: number;
  /** Phút hiển thị: `minute` (+ `addedMinute` nếu bù giờ), như `MatchClock`. */
  minute: number;
  addedMinute: number;
}

/** Số liệu sau trận, chỉ để hiển thị, không nằm trong `stateHash` (`stats/matchStats.ts`). */
export interface MatchStats {
  /** Số tick mỗi đội giữ bóng (bóng dính chân người dẫn). */
  possessionTicks: Record<TeamSide, number>;
  /** Số cú sút trúng đích (`isOnTarget`). */
  shotsOnTarget: Record<TeamSide, number>;
  goals: GoalRecord[];
  /** Người chạm bóng cuối / người chạm trước đó cùng đội (cho kiến tạo); xoá sau mỗi bàn. */
  lastTouch: { playerId: string; team: TeamSide; tick: number } | null;
  prevTouch: { playerId: string; team: TeamSide; tick: number } | null;
  /** Lưới bản đồ nhiệt vị trí (`HEAT_COLS × HEAT_ROWS`), mỗi đội tấn công về col lớn. */
  heat: Record<TeamSide, number[]>;
}

/** Cú đẩy/kéo bóng đổi hướng (F4, `rules/possession.ts`). */
export interface DribbleTouch {
  playerId: string;
  startTick: number;
  kind: 'push' | 'pull';
  /** Vị trí bóng so với người lúc chạm. */
  from: Vec2;
  /** Hướng mới. */
  dir: Vec2;
}

export type SkillKind = 'stepover' | 'hook' | 'roulette';

/** Động tác kỹ thuật đang làm (F21, `actions/skill.ts`). */
export interface SkillMove {
  playerId: string;
  kind: SkillKind;
  startTick: number;
  ticks: number;
  /** Hướng vào và hướng ra, vector đơn vị. */
  from: Vec2;
  dir: Vec2;
  /** Đã gieo hỏng: giữa chừng bóng văng thành bóng tự do. */
  fail: boolean;
}

/** Toàn bộ trạng thái trận — object thường, serialize được bằng JSON. */
export interface MatchState {
  /** Tổng số tick đã chạy. */
  tick: number;
  half: 1 | 2;
  /** Số tick đồng hồ đã chạy trong hiệp hiện tại (đứng yên khi nghỉ giữa hiệp/hết trận). */
  halfTick: number;
  /** Độ dài giờ chính thức một hiệp (s thật). */
  halfLengthSec: number;
  phase: MatchPhase;
  /** Bóng chết (mọi phase trừ `play`) — cho phép thay người (task 5.11). */
  ballDead: boolean;
  /** Tình huống đang chờ thực hiện khi phase là `kickoff`/`dead_ball`, ngược lại null. */
  restart: Restart | null;
  /**
   * Quãng dừng sau bàn thắng / phạm lỗi: bóng đã hết sống nhưng chưa xếp tình huống, cầu thủ đứng
   * thả lỏng, đồng hồ và input dừng. Tới `endTick` mới xếp `plan` (giao bóng / đá phạt / phạt đền).
   */
  deadPause: { endTick: number; plan: RestartPlan; doubleTouch?: true } | null;
  /** Đội chạm bóng cuối, quyết định ném biên/phạt góc/phát bóng. */
  lastTouchTeam: TeamSide;
  stoppage: Stoppage;
  /** Số phút bù giờ công bố khi hết giờ chính thức của hiệp; null khi chưa tới. */
  addedMinutes: number | null;
  difficulty: Difficulty;
  rng: RngState;
  score: Record<TeamSide, number>;
  /** Số cú sút (cả sút phạt, phạt đền) — cho màn kết quả và cân chỉnh. */
  shots: Record<TeamSide, number>;
  /** Số liệu sau trận (bàn thắng, sút trúng đích, kiểm soát bóng). */
  stats: MatchStats;
  /** Cú sút đang bay (thủ môn đội kia phản ứng tính từ `tick`); null khi bóng đã được chạm/chết. */
  lastShot: {
    team: TeamSide;
    tick: number;
    /** Phạt đền: thủ môn đoán sai hướng thì lao ngay về điểm này, bỏ qua đường bóng thật. */
    keeperGuess?: Vec2;
  } | null;
  /** AI điều khiển luôn đội người chơi, input bị bỏ qua. */
  autopilot: boolean;
  /** Đội do người chơi điều khiển (`MatchSetup.humans`). */
  humans: TeamSide[];
  /** Hồ sơ AI của đội người chơi (`MatchSetup.homeAi`). */
  homeAi: 'teammate' | 'proxy';
  formations: Record<TeamSide, Formation>;
  kickoffTeam: TeamSide;
  ball: BallState;
  /** Cầu thủ đang trên sân (người bị thẻ đỏ đã rời sân). */
  players: PlayerState[];
  /** Thẻ phạt theo thứ tự thời gian (cho HUD và màn kết quả). */
  bookings: Booking[];
  /**
   * Người đang nằm sân sau cú xoạc (người xoạc, người bị xoạc ngã/vấp): trượt theo quán tính, không
   * di chuyển, xoạc hay bắt bóng được trước tick này.
   */
  tackleRecovery: Record<string, number>;
  /**
   * Cú xoạc (A) gần nhất, cho render chọn hoạt ảnh. `victimReaction`: người bị xoạc trúng bóng ngã
   * hay vấp (null khi hụt / phạm lỗi — phạm lỗi thì trận dừng).
   */
  lastTackle: {
    tick: number;
    tacklerId: string;
    victimId: string | null;
    outcome: 'won' | 'miss' | 'foul';
    victimReaction: 'fall' | 'stumble' | null;
  } | null;
  /** Người vừa tắc đứng trượt: chưa tắc lại được trước tick này (vẫn di chuyển bình thường). */
  standTackleCooldown: Record<string, number>;
  /**
   * Tắc đứng đang ra chân (F1): người tắc → tick bắt đầu và hướng tắc cố định. Kết quả tính ở tick
   * `startTick + STAND_TACKLE_WINDUP_TICKS`; trong lúc đó người tắc bước theo `dir`, không điều khiển được.
   */
  standTackle: Record<string, { startTick: number; dir: Vec2 }>;
  /** Dự bị còn ngồi ghế (người đã vào sân bị bỏ khỏi đây). */
  bench: Record<TeamSide, MatchPlayerSetup[]>;
  /** Số lượt thay người đã dùng (tối đa 3, `rules/substitution.ts`). */
  subsUsed: Record<TeamSide, number>;
  /** Các lượt thay người theo thứ tự (cho HUD và màn kết quả). */
  substitutions: Substitution[];
  /** Hạn chót người chơi phải thực hiện (ôm bóng / tình huống cố định); null khi không có. */
  actionDeadline: Record<TeamSide, ActionDeadline | null>;
  /** Nghỉ giữa hiệp: tới tick này mà chưa bấm chuyền thì tự đá hiệp 2; null ngoài giờ nghỉ. */
  halfTimeEndTick: number | null;
  /** Nghỉ giữa hiệp: các đội người đã bấm chuyền; đủ mọi đội người thì đá hiệp 2. */
  halfTimeReady: TeamSide[];
  /**
   * Cú sút chưa phân định (chưa vào lưới, ra ngoài, bị thủ môn chạm hay có người khống chế): còi hết
   * hiệp chờ nó xong, tối đa WHISTLE_SHOT_WAIT_TICKS. Khác `lastShot` ở chỗ vẫn còn sau khi thủ môn
   * bị đánh bại. null khi không có.
   */
  shotInFlight: { team: TeamSide; tick: number } | null;
  /**
   * Pha tấn công từ phạt góc / đá phạt gần khung thành đang diễn ra: còi hết hiệp chờ tới khi đội
   * phòng ngự giành bóng, bóng ra xa khung thành, bóng chết hoặc tới `untilTick`. null khi không có.
   */
  setPieceThreat: { team: TeamSide; untilTick: number } | null;
  /** Luân lưu khi hoà sau 2 hiệp; null nếu không có. Giữ lại sau khi hết trận cho màn kết quả. */
  shootout: Shootout | null;
  /** Cầu thủ đang dẫn bóng (bóng dính chân), null khi bóng tự do. */
  ballOwnerId: string | null;
  /** Cú đẩy/kéo bóng đang diễn ra của người dẫn; null khi bóng dính chân bình thường. */
  dribbleTouch: DribbleTouch | null;
  /** Động tác kỹ thuật đang diễn ra của người dẫn; null khi không. */
  skill: SkillMove | null;
  /** Người vừa làm động tác: chưa làm lại được trước tick này. */
  skillCooldown: Record<string, number>;
  /** Tick `ballOwnerId` đổi lần cuối (AI dùng để biết đã giữ bóng bao lâu). */
  ownerSinceTick: number;
  /** Người vừa chuyền/sút/mất bóng không được chạm lại bóng trước tick `untilTick`. */
  /** `touch`: chạm bóng bổng bằng đầu / móc bóng (để phần hiển thị chọn clip). */
  kickLock: { playerId: string; untilTick: number; touch?: 'header' | 'scissor' } | null;
  /** Số tick người chơi đã giữ nút sút (0 = không nạp lực). */
  shotChargeTicks: Record<TeamSide, number>;
  /**
   * Người chơi đang giữ S/A (chuyền) hoặc W / Q+W (chọc khe, `through`) để nạp lực, nhả mới đá: loại
   * chuyền, số tick đã giữ, hướng bấm gần nhất. null khi không nạp.
   */
  passCharge: Record<
    TeamSide,
    { kind: 'ground' | 'lob'; ticks: number; dir: Vec2; through: boolean } | null
  >;
  /**
   * Lệnh chờ sau khi người chơi THẢ D lúc bóng bổng/đường chuyền chưa tới tầm (nạp lực không có bóng):
   * tới `untilTick` mà bóng vào tầm đầu thì đánh đầu, vào tầm chân thì sút một chạm, hết hạn thì huỷ.
   * `dir`: hướng mũi tên lúc thả (đánh đầu chuyền), `aimY`/`finesse`: hướng sút lúc thả.
   */
  aerialPending: Record<
    TeamSide,
    {
      playerId: string;
      untilTick: number;
      power: number;
      aimY: number;
      finesse: boolean;
      dir: Vec2 | null;
    } | null
  >;
  /** Đường bóng bổng hiện tại đã xét tự đổi người cho đội này (reset khi có người giữ bóng hoặc bóng lăn đất). */
  aerialSwitched: Record<TeamSide, boolean>;
  /**
   * Đỡ bóng mượt (~9 tick) sau khi một cầu thủ bắt được bóng tự do; null khi không đỡ. Quyền sở hữu
   * (`ballOwnerId`) đã gán từ tick chạm; bóng nội suy từ `from` về điểm dẫn bóng. Cho phần hiển thị:
   * `foot` = chân đỡ (phía bóng tới), `height` = độ cao bóng lúc chạm (> 0.5 m: đỡ bằng đùi/ngực,
   * thấp hơn: má trong), `startTick` = tick chạm.
   */
  firstTouch: {
    playerId: string;
    startTick: number;
    from: { pos: Vec2; z: number };
    foot: 'left' | 'right';
    height: number;
  } | null;
  /** Cầu thủ người chơi đang điều khiển, theo đội ('' với đội máy). */
  controlledId: Record<TeamSide, string>;
  /** Thủ môn đang lấy đà ném/phát bóng; null khi không. */
  windup: Windup | null;
  /** Người chơi vừa chuyền cho đồng đội: người nhận tự chạy đón; null khi không. */
  passReceiver: Record<TeamSide, PassReceiver | null>;
  /**
   * Luật chuyền về: đội có cầu thủ (không phải thủ môn) vừa cố ý đá/ném bóng đi mà chưa ai khác chạm
   * — thủ môn đội đó không được bắt bằng tay, nhận được thì giữ bằng chân tới khi bóng rời chân.
   * null khi không.
   */
  backPass: TeamSide | null;
  /**
   * Người vừa thực hiện tình huống cố định (bóng rời chân/tay): chạm bóng lần nữa trước khi người
   * khác chạm = lỗi chạm hai lần (đá phạt gián tiếp cho đội kia). null khi không; xoá khi người khác
   * chạm bóng hoặc bóng chết.
   */
  restartToucher: string | null;
  /**
   * Kế hoạch AI tầng đội của từng đội (null = chưa lập). Cả trường null = tắt AI, mọi cầu thủ
   * không do người chơi điều khiển đứng yên — chỉ dùng trong test cơ chế.
   */
  ai: Record<TeamSide, TeamAiState | null> | null;
  /** Input đã áp dụng ở tick trước. */
  input: TeamInputs;
}
