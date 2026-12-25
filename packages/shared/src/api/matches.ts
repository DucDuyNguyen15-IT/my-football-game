import { z } from 'zod';
import { DEFAULT_MATCH_SPEED, Difficulty, MatchOutcome, MatchSpeed, MatchTeamSetup } from '../match';
import { dataEnvelope, Id } from './common';
import { MissionProgress } from './missions';

/** POST /api/v1/matches — bắt đầu trận vs máy (ARCHITECTURE §4.3 #15, §5.2). */
export const StartMatchRequest = z.object({
  difficulty: Difficulty,
  speed: MatchSpeed.default(DEFAULT_MATCH_SPEED),
});
export type StartMatchRequest = z.infer<typeof StartMatchRequest>;

export const StartedMatch = z.object({
  matchId: Id,
  /** Match token (32 byte, base64url) — chỉ trả một lần, nộp lại khi gửi kết quả. */
  token: z.string().min(32),
  /** Seed PRNG của sim (uint32). */
  seed: z.number().int().min(0).max(0xffff_ffff),
  /** Tốc độ trận đã chốt ở server lúc bắt đầu (không đổi giữa trận). */
  speed: MatchSpeed,
  /**
   * Lúc bắt đầu còn trong 15 trận có thưởng/ngày (GMT+7) không — để UI báo trước. Thưởng thật do
   * server đếm lại lúc nộp kết quả.
   */
  rewardEligible: z.boolean(),
  /** Đội người chơi dựng từ đội hình đã lưu, chỉ số hiệu lực (sim dùng thẳng). */
  home: MatchTeamSetup,
  /** Đội máy sinh ở server theo độ khó. */
  away: MatchTeamSetup,
});
export type StartedMatch = z.infer<typeof StartedMatch>;

export const StartMatchResponse = dataEnvelope(StartedMatch);
export type StartMatchResponse = z.infer<typeof StartMatchResponse>;

/** Độ dài tối đa `inputLog` (~42 KB nhị phân), dưới `BODY_LIMIT_BYTES` của server. */
export const INPUT_LOG_MAX_CHARS = 56_000;

/** Số bàn client báo lên. Trần hợp lý 20 (PRD §7) do server kiểm → 422 `match_token_invalid`. */
const Goals = z.number().int().min(0).max(999);

/**
 * POST /api/v1/matches/:id/result (ARCHITECTURE §4.3 #16, §5.2 bước 3). `shootout` = số bàn luân
 * lưu mỗi đội, chỉ hợp lệ khi tỉ số chính hoà và hai số khác nhau. Nộp lại cùng token cho trận đã
 * xong → trả kết quả cũ (client retry an toàn). Tỉ số client báo chỉ để đối chiếu: server tự tính lại
 * từ `inputLog`, lệch → 422 `match_token_invalid`.
 */
export const SubmitMatchResultRequest = z.object({
  token: z.string().min(1).max(128),
  homeGoals: Goals,
  awayGoals: Goals,
  shootout: z.object({ home: Goals, away: Goals }).optional(),
  /**
   * Log input của cả trận (base64url, `@pitch/sim` `replay.ts`): server chạy lại sim để tự tính tỉ số
   * (SEC-07). Trần ký tự nằm dưới giới hạn body 64 KiB của server.
   */
  inputLog: z
    .string()
    .min(1)
    .max(INPUT_LOG_MAX_CHARS)
    .regex(/^[A-Za-z0-9_-]+$/),
});
export type SubmitMatchResultRequest = z.infer<typeof SubmitMatchResultRequest>;

export const MatchResult = z.object({
  outcome: MatchOutcome,
  /** Xu nhận từ trận này; 0 khi đã hết trận có thưởng trong ngày. */
  reward: z.number().int().min(0),
  /** Số dư xu hiện tại. */
  balance: z.number().int().min(0),
  /** Tiến độ nhiệm vụ ngày sau trận (ARCHITECTURE §4.3 #16, F12). */
  missions: z.array(MissionProgress),
});
export type MatchResult = z.infer<typeof MatchResult>;

export const MatchResultResponse = dataEnvelope(MatchResult);
export type MatchResultResponse = z.infer<typeof MatchResultResponse>;

/** Số dòng mỗi trang của lịch sử trận: mặc định / trần (server kẹp, client không vượt được). */
export const MATCH_HISTORY_DEFAULT_LIMIT = 20;
export const MATCH_HISTORY_MAX_LIMIT = 50;

/** GET /api/v1/matches?limit&cursor — cursor = `nextCursor` của trang trước (id trận, mới → cũ). */
export const MatchHistoryQuery = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MATCH_HISTORY_MAX_LIMIT)
    .default(MATCH_HISTORY_DEFAULT_LIMIT),
  cursor: Id.optional(),
});
export type MatchHistoryQuery = z.infer<typeof MatchHistoryQuery>;

export const MatchHistoryItem = z.object({
  id: Id,
  finishedAt: z.string(),
  mode: z.enum(['cpu', 'pvp_ranked', 'pvp_friendly']),
  /** Độ khó máy; null ở trận PvP. */
  difficulty: Difficulty.nullable(),
  /** Tên hiển thị của đối thủ (chỉ PvP; null nếu là máy hoặc tài khoản đối thủ đã xoá). */
  opponent: z.string().nullable(),
  /** Tỉ số theo góc nhìn của người xem: bàn mình / bàn đối thủ. */
  goalsFor: z.number().int(),
  goalsAgainst: z.number().int(),
  outcome: MatchOutcome,
  reward: z.number().int().min(0),
});
export type MatchHistoryItem = z.infer<typeof MatchHistoryItem>;

export const MatchHistoryPage = z.object({
  items: z.array(MatchHistoryItem),
  /** null khi hết trận. */
  nextCursor: Id.nullable(),
});
export type MatchHistoryPage = z.infer<typeof MatchHistoryPage>;

export const MatchHistoryResponse = dataEnvelope(MatchHistoryPage);
export type MatchHistoryResponse = z.infer<typeof MatchHistoryResponse>;
