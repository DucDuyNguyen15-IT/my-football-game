import { z } from 'zod';
import { Foot, Formation, SkillMoves, WeakFoot, PlayerStats, Position } from './domain';

/** Ô đá chính: thủ môn + P1…P6 (vai trò suy từ sơ đồ, xem `FORMATION_LINES`). */
export const STARTER_SLOTS = ['GK', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6'] as const;
/** Ô dự bị B1…B5 (tối đa 5 dự bị, PRD §6.4). */
export const BENCH_SLOTS = ['B1', 'B2', 'B3', 'B4', 'B5'] as const;

export const SquadSlot = z.enum([...STARTER_SLOTS, ...BENCH_SLOTS]);
export type SquadSlot = z.infer<typeof SquadSlot>;

export const isStarterSlot = (slot: SquadSlot): boolean =>
  (STARTER_SLOTS as readonly string[]).includes(slot);

/** Mức độ khó của máy (PRD §5). */
export const Difficulty = z.enum(['easy', 'hard']);
export type Difficulty = z.infer<typeof Difficulty>;

/** Tốc độ trận vs máy được phép (PvP luôn 1×). */
export const MATCH_SPEEDS = [0.75, 1, 1.25, 1.5] as const;
export const DEFAULT_MATCH_SPEED = 1 as const;
export const MatchSpeed = z.union([z.literal(0.75), z.literal(1), z.literal(1.25), z.literal(1.5)]);
export type MatchSpeed = z.infer<typeof MatchSpeed>;

export const MatchPlayerSetup = z.object({
  slot: SquadSlot,
  position: Position,
  /** Chỉ số đã hiệu lực (đã áp cấp ép thẻ và phạt sai vị trí) — sim dùng thẳng. */
  stats: PlayerStats,
  /** Chân thuận của thẻ; không có (dữ liệu demo) = chân phải. */
  foot: Foot.optional(),
  /** Chân nghịch 2–5 sao; không có (dữ liệu demo) = không phạt. */
  weakFoot: WeakFoot.optional(),
  /** Sao kỹ thuật 1–5; không có (dữ liệu demo, trận cũ) = 1. */
  skillMoves: SkillMoves.optional(),
  /** Có khi đội đến từ server (GĐ6); dữ liệu demo không có. */
  cardId: z.string().optional(),
  level: z.number().int().min(0).max(5).optional(),
});
export type MatchPlayerSetup = z.infer<typeof MatchPlayerSetup>;

/** Một đội vào trận: 7 đá chính + tối đa 5 dự bị. Cũng là `MatchTeam` trong API (ARCHITECTURE §4.3). */
export const MatchTeamSetup = z
  .object({
    formation: Formation,
    players: z.array(MatchPlayerSetup).min(STARTER_SLOTS.length).max(12),
  })
  .superRefine((team, ctx) => {
    const slots = team.players.map((p) => p.slot);
    if (new Set(slots).size !== slots.length) {
      ctx.addIssue({ code: 'custom', path: ['players'], message: 'Trùng ô trong đội hình' });
    }
    for (const slot of STARTER_SLOTS) {
      if (!slots.includes(slot)) {
        ctx.addIssue({ code: 'custom', path: ['players'], message: `Thiếu ô đá chính ${slot}` });
      }
    }
  });
export type MatchTeamSetup = z.infer<typeof MatchTeamSetup>;

/**
 * Kết quả trận theo góc nhìn người chơi (enum `match_outcome`, PRD §7.1). Hoà sau 2 hiệp phân định
 * bằng luân lưu → `shootout_win` / `shootout_loss`; `draw` chỉ khi không có luân lưu.
 */
export const MatchOutcome = z.enum(['win', 'draw', 'loss', 'shootout_win', 'shootout_loss']);
export type MatchOutcome = z.infer<typeof MatchOutcome>;
