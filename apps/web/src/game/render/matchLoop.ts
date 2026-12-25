/**
 * Tiện ích vòng lặp thời gian trận và lưu tuỳ chọn tốc độ trận máy (F18), thuần (không Three.js/DOM).
 * Tốc độ chỉ nhân thời gian mô phỏng (`simDt`); chuyển cảnh, phát lại quay chậm vẫn theo giờ thật.
 */
import { DEFAULT_MATCH_SPEED, MATCH_SPEEDS, type MatchSpeed } from '@pitch/shared';
import { TICK_DT } from '@pitch/sim';
import type { Locale } from '../../i18n/i18n';

/** Khung hình bị treo lâu (tab ẩn, debugger) thì bỏ bớt thời gian, không chạy dồn hàng trăm tick. */
export const MAX_FRAME_SEC = 0.25;

const SPEED_KEY = 'mfg.play.speed';
const ALLOWED_SPEEDS = new Set<number>(MATCH_SPEEDS);

/** Kẹp thời gian khung hình (ms → s) để tránh chạy dồn khi tab bị treo. */
export function clampFrameDt(frameMs: number): number {
  if (!(frameMs > 0)) return 0;
  return Math.min(frameMs / 1000, MAX_FRAME_SEC);
}

/** Cộng thời gian mô phỏng (đã nhân tốc độ trận) vào accumulator và tính số tick 1/60 s cần chạy. */
export function advanceAccumulator(
  accumulator: number,
  dtSec: number,
  speed: MatchSpeed = DEFAULT_MATCH_SPEED,
): { simDt: number; ticks: number; nextAccumulator: number } {
  const simDt = dtSec > 0 ? dtSec * speed : 0;
  let nextAccumulator = accumulator + simDt;
  let ticks = 0;
  while (nextAccumulator >= TICK_DT) {
    nextAccumulator -= TICK_DT;
    ticks++;
  }
  return { simDt, ticks, nextAccumulator };
}

/** Nhãn tốc độ trận theo ngôn ngữ (vi dùng dấu phẩy, en dùng dấu chấm). */
export function formatMatchSpeed(speed: MatchSpeed, locale: Locale): string {
  const raw = String(speed);
  return `${locale === 'vi' ? raw.replace('.', ',') : raw}×`;
}

/** Lưu tốc độ trận máy lần trước vào localStorage, bọc try/catch. */
export function saveMatchSpeed(storage: Storage | null, speed: MatchSpeed): void {
  if (!storage) return;
  try {
    storage.setItem(SPEED_KEY, String(speed));
  } catch {
    /* localStorage bị chặn hoặc đầy — bỏ qua */
  }
}

/** Đọc tốc độ trận máy đã lưu; giá trị lạ/hỏng → mặc định 1×. */
export function loadSavedMatchSpeed(storage: Storage | null): MatchSpeed {
  if (!storage) return DEFAULT_MATCH_SPEED;
  try {
    const raw = storage.getItem(SPEED_KEY);
    if (raw === null) return DEFAULT_MATCH_SPEED;
    const n = Number(raw);
    return ALLOWED_SPEEDS.has(n) ? (n as MatchSpeed) : DEFAULT_MATCH_SPEED;
  } catch {
    return DEFAULT_MATCH_SPEED;
  }
}
