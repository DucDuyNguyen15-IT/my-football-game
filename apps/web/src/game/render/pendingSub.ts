import { canSubstituteNow, checkSubStructure, substitute, type MatchState } from '@pitch/sim';
import type { SquadSlot } from '@pitch/shared';

/** Lệnh thay người của đội nhà đang xếp chờ bóng chết (mỗi lúc một lệnh; lệnh mới thay lệnh cũ). */
export interface PendingSub {
  outId: string;
  benchSlot: SquadSlot;
}

/** Nhận lệnh mới: sai cấu trúc thì giữ nguyên lệnh cũ; đúng thì thay lệnh cũ. */
export function queueSub(
  state: MatchState,
  current: PendingSub | null,
  next: PendingSub,
): PendingSub | null {
  return checkSubStructure(state, 'home', next.outId, next.benchSlot) ? current : next;
}

/**
 * Áp lệnh chờ khi sim cho phép (`canSubstituteNow`). Lệnh vừa thành không hợp lệ (vd người ra bị đỏ)
 * thì bỏ. `applied` có giá trị khi vừa thay xong (để ghi input log đúng tick của state trước khi thay).
 */
export function flushPendingSub(
  state: MatchState,
  pending: PendingSub | null,
): { state: MatchState; pending: PendingSub | null; applied: PendingSub | null } {
  if (!pending || !canSubstituteNow(state)) return { state, pending, applied: null };
  const r = substitute(state, 'home', pending.outId, pending.benchSlot);
  return r.ok
    ? { state: r.state, pending: null, applied: pending }
    : { state, pending: null, applied: null };
}
