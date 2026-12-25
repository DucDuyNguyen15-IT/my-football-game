/**
 * Bộ lưu highlight trận đấu (F16), thuần (không Three.js/DOM) để test.
 * Giữ lại bàn thắng, cứu thua và sút trúng đích đáng xem trong trần số pha & trần bộ nhớ cố định;
 * không đụng `packages/sim`. Dùng độc lập với `REPLAY_AFTER_TICKS` để không bị ảnh hưởng khi F17 đổi.
 */
import { attackSign, matchClock, type MatchState, type TeamSide } from '@pitch/sim';
import { ReplayBuffer } from './replay';

export type HighlightKind = 'goal' | 'save' | 'shot_on_target';

const PRIORITY: Record<HighlightKind, number> = {
  goal: 3,
  save: 2,
  shot_on_target: 1,
};

/** Số tick giữ trước khoảnh khắc sự kiện (2,5 s ở 60 Hz). */
export const HIGHLIGHT_BEFORE_TICKS = 150;
/** Số tick giữ sau khoảnh khắc sự kiện (độc lập với `REPLAY_AFTER_TICKS`). */
export const HIGHLIGHT_AFTER_TICKS = 50;
/** Cửa sổ gộp / nâng cấp chuỗi sự kiện cùng một pha (3 s). */
export const HIGHLIGHT_MERGE_TICKS = 180;
/** Trần số pha highlight giữ lại mỗi trận. */
export const MAX_HIGHLIGHTS = 12;
/** Trần tổng số khung hình của mọi highlight (≈ 12 × 200). */
export const MAX_HIGHLIGHT_FRAMES = 2400;
/** Ước lượng bộ nhớ mỗi khung sau khi bỏ `ai` (~4 KB / state). */
export const ESTIMATED_FRAME_BYTES = 4096;
/** Trần bộ nhớ ước lượng (~9,83 MB, dưới 10 MB). */
export const MAX_HIGHLIGHT_BYTES = MAX_HIGHLIGHT_FRAMES * ESTIMATED_FRAME_BYTES;

export interface HighlightClip {
  readonly id: string;
  readonly kind: HighlightKind;
  readonly team: TeamSide;
  /** Cầu thủ nổi bật (ghi bàn / thủ môn cứu thua / người sút); null nếu không xác định. */
  readonly playerId: string | null;
  readonly ownGoal: boolean;
  readonly minute: number;
  readonly addedMinute: number;
  readonly eventTick: number;
  /** Phía khung thành nơi pha bóng diễn ra: +1 (x > 0), −1 (x < 0). */
  readonly side: 1 | -1;
  /** Chỉ số khung sự kiện trong `frames` (−1 nếu không phải bàn thắng). */
  readonly goalIndex: number;
  readonly frames: readonly MatchState[];
}

interface DetectedEvent {
  kind: HighlightKind;
  team: TeamSide;
  playerId: string | null;
  ownGoal: boolean;
  minute: number;
  addedMinute: number;
  eventTick: number;
  side: 1 | -1;
}

interface PendingClip {
  id: string;
  event: DetectedEvent;
  frames: MatchState[];
  eventIndex: number;
  remainingAfter: number;
}

/** Bỏ cây kế hoạch AI khỏi bản chụp để giảm bộ nhớ mỗi khung highlight. */
export function stripStateForHighlight(state: MatchState): MatchState {
  return { ...state, ai: null };
}

/** Bóng bị thủ môn chạm đổi hướng hoặc giảm tốc rõ (cùng tiêu chí `animation.ts`). */
function deflected(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const la = Math.hypot(a.x, a.y);
  const lb = Math.hypot(b.x, b.y);
  if (la < 1e-6) return false;
  if (lb < la * 0.7) return true;
  return (a.x * b.x + a.y * b.y) / (la * lb) < 0.9;
}

/** Phát hiện sự kiện highlight từ cặp `(prev, curr)` liên tiếp (bỏ qua loạt luân lưu). */
function detectHighlightEvent(prev: MatchState, curr: MatchState): DetectedEvent | null {
  if (curr.phase === 'shootout') return null;

  // 1. Bàn thắng (ưu tiên cao nhất).
  for (const team of ['home', 'away'] as const) {
    if (curr.score[team] > prev.score[team]) {
      const lastGoal = curr.stats.goals.at(-1);
      const clock = matchClock(prev);
      return {
        kind: 'goal',
        team,
        playerId: lastGoal?.scorerId ?? null,
        ownGoal: lastGoal?.ownGoal ?? false,
        minute: lastGoal?.minute ?? clock.minute,
        addedMinute: lastGoal?.addedMinute ?? clock.addedMinute,
        eventTick: curr.tick,
        side: prev.ball.pos.x >= 0 ? 1 : -1,
      };
    }
  }

  // 2. Cứu thua của thủ môn (bắt dính hoặc đẩy cú sút của đối phương).
  const prevShot = prev.lastShot;
  if (prevShot) {
    const catcherId = curr.ballOwnerId;
    const catcher = catcherId ? curr.players.find((p) => p.id === catcherId) : undefined;
    if (catcher?.position === 'GK' && prev.ballOwnerId === null && prevShot.team !== catcher.team) {
      const clock = matchClock(curr);
      return {
        kind: 'save',
        team: catcher.team,
        playerId: catcher.id,
        ownGoal: false,
        minute: clock.minute,
        addedMinute: clock.addedMinute,
        eventTick: curr.tick,
        side: catcher.pos.x >= 0 ? 1 : -1,
      };
    }
    const lock = curr.kickLock;
    const newLock =
      lock !== null &&
      (prev.kickLock?.playerId !== lock.playerId || prev.kickLock.untilTick !== lock.untilTick);
    const parrier = lock && newLock ? curr.players.find((p) => p.id === lock.playerId) : undefined;
    if (
      parrier?.position === 'GK' &&
      curr.ballOwnerId === null &&
      prevShot.team !== parrier.team &&
      curr.lastShot === null &&
      deflected(prev.ball.vel, curr.ball.vel)
    ) {
      const clock = matchClock(curr);
      return {
        kind: 'save',
        team: parrier.team,
        playerId: parrier.id,
        ownGoal: false,
        minute: clock.minute,
        addedMinute: clock.addedMinute,
        eventTick: curr.tick,
        side: parrier.pos.x >= 0 ? 1 : -1,
      };
    }
  }

  // 3. Cú sút trúng đích (nếu sau đó thành bàn hoặc cứu thua sẽ tự nâng cấp trong cửa sổ gộp).
  for (const team of ['home', 'away'] as const) {
    if (curr.stats.shotsOnTarget[team] > prev.stats.shotsOnTarget[team]) {
      const clock = matchClock(curr);
      const shooterId =
        curr.kickLock?.playerId ?? prev.ballOwnerId ?? curr.stats.lastTouch?.playerId ?? null;
      return {
        kind: 'shot_on_target',
        team,
        playerId: shooterId,
        ownGoal: false,
        minute: clock.minute,
        addedMinute: clock.addedMinute,
        eventTick: curr.tick,
        side: attackSign(team, prev.half),
      };
    }
  }

  return null;
}

/** Ghi lại highlight có trần số pha và trần bộ nhớ. */
export class HighlightRecorder {
  private readonly preBuffer = new ReplayBuffer(HIGHLIGHT_BEFORE_TICKS + 1);
  private pending: PendingClip[] = [];
  private clips: HighlightClip[] = [];
  private nextId = 1;

  /** Tổng số khung đang giữ (đã chốt + đang quay đuôi). */
  frameCount(): number {
    let total = 0;
    for (const c of this.clips) total += c.frames.length;
    for (const p of this.pending) total += p.frames.length;
    return total;
  }

  /** Bộ nhớ ước lượng (byte) của các clip đang giữ. */
  estimatedBytes(): number {
    return this.frameCount() * ESTIMATED_FRAME_BYTES;
  }

  /** Bản sao nông danh sách clip đã chốt (thứ tự thời gian). */
  snapshot(): HighlightClip[] {
    return [...this.clips];
  }

  /** Ghi thêm một cặp tick; trả `true` nếu danh sách clip đã chốt thay đổi. */
  record(prev: MatchState, curr: MatchState): boolean {
    if (curr.tick <= prev.tick) return false;

    // Tick nhảy cóc (VD PvP catchup): không ghép khung đứt quãng.
    if (curr.tick !== prev.tick + 1) {
      this.pending = [];
      this.preBuffer.clear();
      this.preBuffer.push(stripStateForHighlight(curr));
      return false;
    }

    const slim = stripStateForHighlight(curr);
    this.preBuffer.push(slim);

    let changed = false;
    const stillPending: PendingClip[] = [];
    for (const p of this.pending) {
      p.frames.push(slim);
      p.remainingAfter--;
      if (p.remainingAfter <= 0) {
        if (this.commit(p)) changed = true;
      } else {
        stillPending.push(p);
      }
    }
    this.pending = stillPending;

    const ev = detectHighlightEvent(prev, curr);
    if (!ev) return changed;

    // Nâng cấp clip đang quay đuôi cùng phía nếu ưu tiên cao hơn.
    const pendingIdx = this.pending.findIndex(
      (p) =>
        p.event.side === ev.side && ev.eventTick - p.event.eventTick <= HIGHLIGHT_MERGE_TICKS,
    );
    if (pendingIdx >= 0) {
      const target = this.pending[pendingIdx]!;
      if (PRIORITY[ev.kind] > PRIORITY[target.event.kind]) {
        target.event = ev;
        target.eventIndex = target.frames.length - 1;
        target.remainingAfter = Math.max(target.remainingAfter, HIGHLIGHT_AFTER_TICKS);
      }
      return changed;
    }

    // Gộp/nâng cấp với clip đã chốt gần đó (tránh ghi trùng sút trúng đích + cứu thua/bàn thắng).
    const recentIdx = this.clips.findIndex(
      (c) => c.side === ev.side && ev.eventTick - c.eventTick <= HIGHLIGHT_MERGE_TICKS,
    );
    if (recentIdx >= 0) {
      const existing = this.clips[recentIdx]!;
      if (PRIORITY[ev.kind] <= PRIORITY[existing.kind]) return changed;
      this.clips.splice(recentIdx, 1);
      changed = true;
    }

    const frames = this.preBuffer.frames();
    this.pending.push({
      id: `hl-${this.nextId++}`,
      event: ev,
      frames,
      eventIndex: frames.length - 1,
      remainingAfter: HIGHLIGHT_AFTER_TICKS,
    });
    return changed;
  }

  /** Chốt mọi clip đang quay đuôi (lúc hết trận) và trả danh sách cuối cùng. */
  flush(): HighlightClip[] {
    const rest = this.pending;
    this.pending = [];
    for (const p of rest) {
      if (p.frames.length >= 2) this.commit(p);
    }
    return this.snapshot();
  }

  /** Giải phóng toàn bộ mảng khung hình khi rời trận để tránh rò bộ nhớ. */
  clear(): void {
    this.preBuffer.clear();
    this.pending = [];
    this.clips = [];
  }

  private commit(p: PendingClip): boolean {
    if (p.frames.length < 2) return false;
    const clip: HighlightClip = {
      id: p.id,
      kind: p.event.kind,
      team: p.event.team,
      playerId: p.event.playerId,
      ownGoal: p.event.ownGoal,
      minute: p.event.minute,
      addedMinute: p.event.addedMinute,
      eventTick: p.event.eventTick,
      side: p.event.side,
      goalIndex: p.event.kind === 'goal' ? p.eventIndex : -1,
      frames: p.frames,
    };

    const incomingPriority = PRIORITY[clip.kind];
    let committedFrames = this.clips.reduce((s, c) => s + c.frames.length, 0);

    while (
      this.clips.length >= MAX_HIGHLIGHTS ||
      committedFrames + clip.frames.length > MAX_HIGHLIGHT_FRAMES
    ) {
      const victimIdx = this.pickEvictIndex();
      if (victimIdx < 0) return false;
      const victim = this.clips[victimIdx]!;
      // Không để pha ưu tiên thấp đẩy bàn thắng / cứu thua ra khỏi danh sách.
      if (incomingPriority < PRIORITY[victim.kind]) return false;
      this.clips.splice(victimIdx, 1);
      committedFrames -= victim.frames.length;
    }

    this.clips.push(clip);
    this.clips.sort((a, b) => a.eventTick - b.eventTick);
    return true;
  }

  /** Chọn clip bị loại khi chạm trần: ưu tiên thấp nhất, nếu bằng thì cũ nhất. */
  private pickEvictIndex(): number {
    if (this.clips.length === 0) return -1;
    let best = 0;
    for (let i = 1; i < this.clips.length; i++) {
      const cur = this.clips[i]!;
      const prev = this.clips[best]!;
      const pc = PRIORITY[cur.kind];
      const pp = PRIORITY[prev.kind];
      if (pc < pp || (pc === pp && cur.eventTick < prev.eventTick)) best = i;
    }
    return best;
  }
}
