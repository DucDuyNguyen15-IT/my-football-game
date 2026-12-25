import type { SquadSlot } from '@pitch/shared';
import type { InputRecorder, MatchState } from '@pitch/sim';
import type { AnimEvent } from './render/animation';
import type { HighlightClip } from './render/highlights';

/** Lệnh React gửi vào trận (renderer áp bằng hàm của sim, kể cả lúc tạm dừng). */
export type MatchCommand =
  { type: 'substitute'; outId: string; benchSlot: SquadSlot } | { type: 'cancel_sub' };

/** Kênh renderer ↔ React (HUD): React đọc state để hiển thị, renderer hỏi có đang tạm dừng không. */
export interface MatchBridge {
  isPaused(): boolean;
  /** Gọi sau mỗi khung hình có tick mới (và sau khi áp lệnh). */
  onState(state: MatchState): void;
  /** Cặp state liên tiếp đã chạy + `anim` đã tính sẵn (không gọi khi replay hay catchup nhảy xa). */
  onTickPair?(prev: MatchState, curr: MatchState, anim: readonly AnimEvent[]): void;
  /** Lấy (và xoá) các lệnh đang chờ; renderer gọi mỗi khung hình. */
  takeCommands?(): MatchCommand[];
  /** Renderer báo lệnh thay người đang xếp chờ bóng chết (null = không có). */
  onPendingSub?(pending: { outId: string; benchSlot: SquadSlot } | null): void;
  /** Nơi renderer ghi input theo tick + thay người để nộp kèm kết quả (SEC-07); renderer tự `reset()` lúc dựng. */
  recorder?: InputRecorder;
  /** Báo danh sách highlight đã chốt (bàn thắng, cứu thua, sút trúng đích). */
  onHighlights?(clips: readonly HighlightClip[]): void;
}

/** Mức đồ hoạ (ADR-0009): Thấp tắt bóng đổ thật, giảm độ phân giải cho máy yếu. */
export type GraphicsQuality = 'high' | 'low';

/** Chi tiết đồ hoạ người chơi bật/tắt riêng (task 5.21). */
export type GraphicsToggle =
  'shadows' | 'postFx' | 'ssao' | 'floodSpots' | 'skyAndRoof' | 'grass3d' | 'crowd' | 'replay';

export type TimeOfDay = 'night' | 'dusk' | 'day';

/** Cài đặt đồ hoạ: preset + phần bật/tắt đè lên preset + thời điểm trận. */
export interface GraphicsSettings {
  preset: GraphicsQuality;
  overrides: Partial<Record<GraphicsToggle, boolean>>;
  timeOfDay: TimeOfDay;
}
