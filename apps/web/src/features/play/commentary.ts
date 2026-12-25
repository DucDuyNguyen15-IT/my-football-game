/**
 * Bộ phát hiện sự kiện và chọn câu bình luận (thuần, không React/Three.js/Audio).
 * Tái dùng `AnimEvent[]` từ `MatchRenderer` (chỉ gọi `animationEvents` nếu caller không truyền)
 * và `summarizeFoul` từ `render/transition.ts` để không tính lại logic phát hiện sự kiện.
 */
import type { MatchState, TeamSide } from '@pitch/sim';
import { animationEvents, type AnimEvent, type ClipName } from '../../game/render/animation';
import { summarizeFoul } from '../../game/render/transition';
import { playerNumber } from '../../game/render/view';
import rawLines from './commentaryLines.json';

export type CommentaryCategory =
  | 'kickoff'
  | 'goal'
  | 'save'
  | 'miss'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'penalty'
  | 'sub'
  | 'half_time'
  | 'full_time';

export interface CommentaryLine {
  readonly id: string;
  readonly vi: string;
  readonly en: string;
}

export interface CommentaryEvent {
  readonly category: CommentaryCategory;
  readonly tick: number;
  readonly team?: TeamSide;
  readonly playerId?: string | null;
  readonly outPlayerId?: string | null;
}

export interface SelectedCommentary {
  readonly event: CommentaryEvent;
  readonly line: CommentaryLine;
  readonly interrupt: boolean;
  readonly showMs: number;
}

export interface ActiveCommentary {
  readonly id: number;
  readonly category: CommentaryCategory;
  readonly lineId: string;
  readonly text: string;
  readonly subject: string | null;
}

export const COMMENTARY_LINES: Readonly<Record<CommentaryCategory, readonly CommentaryLine[]>> =
  rawLines;

/** Mức ưu tiên chọn câu & chen ngang; bàn thắng luôn ngắt câu đang đọc. */
export const COMMENTARY_PRIORITY: Readonly<Record<CommentaryCategory, number>> = {
  goal: 100,
  full_time: 90,
  penalty: 85,
  red_card: 84,
  half_time: 80,
  yellow_card: 70,
  save: 65,
  foul: 50,
  miss: 45,
  sub: 40,
  kickoff: 35,
};

export const COMMENTARY_SHOW_MS = 3800;
export const GOAL_COMMENTARY_SHOW_MS = 4500;

/** Các clip thủ môn cản phá / bắt bóng sau cú sút để nhận diện pha cứu thua. */
const SAVE_CLIPS: ReadonlySet<ClipName> = new Set<ClipName>([
  'gk_scoop',
  'gk_catch_low',
  'gk_catch',
  'gk_catch_high',
  'gk_block_left',
  'gk_block_right',
  'gk_dive_left',
  'gk_dive_right',
  'gk_dive_high_left',
  'gk_dive_high_right',
  'gk_block_alt_left',
  'gk_block_alt_right',
]);

function isGoalKeeper(state: MatchState, id: string | null | undefined): boolean {
  if (!id) return false;
  return state.players.some((p) => p.id === id && p.position === 'GK');
}

/**
 * Suy ra các sự kiện bình luận giữa hai `MatchState` liên tiếp.
 * Cho phép `curr.tick === prev.tick` duy nhất khi vừa áp lệnh thay người thủ công.
 */
export function detectCommentaryEvents(
  prev: MatchState,
  curr: MatchState,
  anim?: readonly AnimEvent[],
): CommentaryEvent[] {
  const subAdded = curr.substitutions.length > prev.substitutions.length;
  if (curr.tick < prev.tick) return [];
  if (curr.tick === prev.tick && !subAdded) return [];

  const events: CommentaryEvent[] = [];
  const tick = curr.tick;
  let hasSave = false;

  // 1. Bàn thắng thường hoặc luân lưu thành công.
  let scored = false;
  for (const team of ['home', 'away'] as const) {
    if (curr.score[team] > prev.score[team]) {
      const lastGoal = curr.stats.goals.at(-1);
      events.push({
        category: 'goal',
        tick,
        team,
        playerId: lastGoal?.scorerId ?? null,
      });
      scored = true;
    }
  }
  if (!scored && curr.shootout) {
    for (const team of ['home', 'away'] as const) {
      const before = prev.shootout?.[team].length ?? 0;
      const newKicks = curr.shootout[team].slice(before);
      if (newKicks.some(Boolean)) {
        events.push({ category: 'goal', tick, team });
        scored = true;
      }
    }
  }

  // 2. Hết trận / hết hiệp.
  if (prev.phase !== 'full_time' && curr.phase === 'full_time') {
    events.push({ category: 'full_time', tick });
  } else if (prev.phase !== 'half_time' && curr.phase === 'half_time') {
    events.push({ category: 'half_time', tick });
  }

  // 3. Thẻ phạt mới (đỏ ưu tiên hơn vàng nếu cùng tick nhận thẻ vàng thứ hai + đỏ).
  const newBookings = curr.bookings.slice(prev.bookings.length);
  if (newBookings.length > 0) {
    const red = newBookings.find((b) => b.card === 'red');
    if (red) {
      events.push({ category: 'red_card', tick, team: red.team, playerId: red.playerId });
    } else {
      const yellow = newBookings.find((b) => b.card === 'yellow');
      if (yellow) {
        events.push({
          category: 'yellow_card',
          tick,
          team: yellow.team,
          playerId: yellow.playerId,
        });
      }
    }
  }

  // 4. Phạt đền / phạm lỗi (chỉ phát một lần lúc bắt đầu quãng dừng hoặc vào thẳng dead_ball).
  const pauseStarted = !prev.deadPause && curr.deadPause !== null;
  const directRestart =
    prev.deadPause === null &&
    curr.phase === 'dead_ball' &&
    curr.restart !== null &&
    prev.restart?.startTick !== curr.restart.startTick;
  const foulType = pauseStarted
    ? curr.deadPause!.plan.type
    : directRestart
      ? curr.restart!.type
      : null;
  const foulTeam = pauseStarted
    ? curr.deadPause!.plan.team
    : directRestart
      ? curr.restart!.team
      : undefined;

  if (foulType === 'penalty') {
    events.push({ category: 'penalty', tick, team: foulTeam });
  } else if (foulType === 'free_kick') {
    const summary = summarizeFoul(prev, curr);
    events.push({
      category: 'foul',
      tick,
      team: foulTeam,
      playerId: summary.tacklerId ?? summary.victimId ?? null,
    });
  }

  // 5. Cứu thua của thủ môn sau cú sút (tái dùng danh sách `anim`).
  if (prev.lastShot !== null && !scored) {
    const animEvents = anim ?? animationEvents(prev, curr);
    for (const e of animEvents) {
      if (e.clip === 'first_touch' || !SAVE_CLIPS.has(e.clip)) continue;
      const gk = curr.players.find((p) => p.id === e.playerId && p.position === 'GK');
      if (!gk || gk.team === prev.lastShot.team) continue;
      events.push({ category: 'save', tick, team: gk.team, playerId: gk.id });
      hasSave = true;
      break;
    }
  }

  // 6. Sút hỏng (phát bóng sau cú sút đang bay, hoặc đá trượt luân lưu không kèm cứu thua).
  if (
    !scored &&
    !hasSave &&
    prev.shotInFlight !== null &&
    curr.phase === 'dead_ball' &&
    curr.restart?.type === 'goal_kick' &&
    curr.restart.team !== prev.shotInFlight.team &&
    curr.score.home === prev.score.home &&
    curr.score.away === prev.score.away
  ) {
    const lastTouch = prev.stats.lastTouch;
    const isGkKick = lastTouch ? isGoalKeeper(prev, lastTouch.playerId) : false;
    if (!isGkKick) {
      events.push({
        category: 'miss',
        tick,
        team: prev.shotInFlight.team,
        playerId: lastTouch?.team === prev.shotInFlight.team ? lastTouch.playerId : null,
      });
    }
  } else if (!scored && !hasSave && curr.shootout) {
    for (const team of ['home', 'away'] as const) {
      const before = prev.shootout?.[team].length ?? 0;
      const newKicks = curr.shootout[team].slice(before);
      if (newKicks.some((hit) => !hit)) {
        events.push({ category: 'miss', tick, team });
      }
    }
  }

  // 7. Thay người mới.
  if (subAdded) {
    const latest = curr.substitutions.at(-1)!;
    events.push({
      category: 'sub',
      tick,
      team: latest.team,
      playerId: latest.inId,
      outPlayerId: latest.outId,
    });
  }

  // 8. Giao bóng đầu hiệp 1 và đầu hiệp 2.
  const firstKickoff =
    prev.phase === 'kickoff' && curr.phase === 'play' && prev.restart?.startTick === 0;
  const secondHalfStart = prev.half === 1 && curr.half === 2;
  if (firstKickoff || secondHalfStart) {
    events.push({ category: 'kickoff', tick, team: curr.restart?.team ?? prev.kickoffTeam });
  }

  return events;
}

/**
 * Nhãn cầu thủ hiển thị kèm phần chữ bình luận (KHÔNG dùng cho giọng đọc TTS).
 * Ưu tiên tên ngắn từ danh mục thẻ; thiếu thì dùng `#số_áo`.
 */
export function formatCommentarySubject(
  event: CommentaryEvent,
  playerNames?: Readonly<Record<string, string>>,
): string | null {
  const labelOf = (id: string) => playerNames?.[id] ?? `#${playerNumber(id)}`;
  switch (event.category) {
    case 'kickoff':
    case 'half_time':
    case 'full_time':
    case 'penalty':
      return null;
    case 'sub':
      if (event.playerId && event.outPlayerId) {
        return `▲${labelOf(event.playerId)} / ▼${labelOf(event.outPlayerId)}`;
      }
      return event.playerId ? labelOf(event.playerId) : null;
    case 'goal':
    case 'save':
    case 'miss':
    case 'foul':
    case 'yellow_card':
    case 'red_card':
      return event.playerId ? labelOf(event.playerId) : null;
  }
}

export function commentaryAudioUrl(lineId: string, baseUrl = '/'): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}audio/commentary/vi/${lineId}.mp3`;
}

/** Hash tất định nhẹ để chọn câu tự nhiên mà không phụ thuộc `Math.random`. */
function deterministicIndex(count: number, seed: number): number {
  let h = (seed ^ 2166136261) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return count > 0 ? h % count : 0;
}

/**
 * Bộ chọn câu bình luận có trạng thái ưu tiên và chống lặp câu liền kề trong cùng loại.
 */
export class CommentarySelector {
  private active: { category: CommentaryCategory; priority: number; untilMs: number } | null = null;
  private readonly lastByCategory = new Map<CommentaryCategory, string>();
  private seq = 0;

  constructor(private readonly pick?: (count: number, event: CommentaryEvent) => number) {}

  consider(events: readonly CommentaryEvent[], nowMs: number): SelectedCommentary | null {
    if (events.length === 0) return null;
    // Chọn sự kiện có độ ưu tiên cao nhất trong cùng tick.
    let best = events[0]!;
    for (let i = 1; i < events.length; i++) {
      const candidate = events[i]!;
      if (COMMENTARY_PRIORITY[candidate.category] > COMMENTARY_PRIORITY[best.category]) {
        best = candidate;
      }
    }

    const priority = COMMENTARY_PRIORITY[best.category];
    let interrupt = false;
    if (this.active && nowMs < this.active.untilMs) {
      if (best.category === 'goal') {
        interrupt = true;
      } else if (priority > this.active.priority) {
        interrupt = true;
      } else {
        return null;
      }
    }

    const pool = COMMENTARY_LINES[best.category];
    const lastId = this.lastByCategory.get(best.category);
    const eligible = pool.length > 1 ? pool.filter((l) => l.id !== lastId) : pool;
    const rawIndex = this.pick
      ? this.pick(eligible.length, best)
      : deterministicIndex(eligible.length, best.tick * 31 + this.seq);
    const idx = ((Math.floor(rawIndex) % eligible.length) + eligible.length) % eligible.length;
    const line = eligible[idx]!;

    this.seq += 1;
    this.lastByCategory.set(best.category, line.id);
    const showMs = best.category === 'goal' ? GOAL_COMMENTARY_SHOW_MS : COMMENTARY_SHOW_MS;
    this.active = { category: best.category, priority, untilMs: nowMs + showMs };

    return { event: best, line, interrupt, showMs };
  }

  reset(): void {
    this.active = null;
    this.lastByCategory.clear();
    this.seq = 0;
  }
}
