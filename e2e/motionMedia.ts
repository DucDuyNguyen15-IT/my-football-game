import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MotionFrame } from '../apps/web/src/game/render/motionLog';

/** Phần ffmpeg dùng chung cho các spec soi chuyển động (đơn người, PvP): cắt clip + ảnh ghép. */

const FONT = 'C\\:/Windows/Fonts/arial.ttf';
const hasFont = existsSync('C:/Windows/Fonts/arial.ttf');

/** `MOTION_SHEETS=0` tắt ảnh ghép. */
export const sheetsEnabled = (): boolean => process.env.MOTION_SHEETS !== '0';

export interface ClipResult {
  clip: string;
  /** Tên file ảnh ghép (nếu có). */
  sheet?: string;
  /** Ô có nhãn thời gian video không (không thì đọc theo thứ tự trái→phải, trên→dưới). */
  labelled?: boolean;
}

/**
 * Cắt `video` từ giây `from` đến `to` thành `<base>.mp4` trong `outDir`, rồi (nếu bật) ghép khung
 * hình lấy mẫu ~7 khung/giây thành lưới 4 cột `<base>.png`. Ném lỗi nếu ffmpeg lỗi.
 */
export function cutClip(
  video: string,
  outDir: string,
  base: string,
  from: number,
  to: number,
): ClipResult {
  const clipName = `${base}.mp4`;
  const clipPath = join(outDir, clipName);
  const ff = (args: string[]) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
  ff([
    '-ss',
    from.toFixed(2),
    '-to',
    to.toFixed(2),
    '-i',
    video,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '26',
    '-an',
    clipPath,
  ]);
  if (!sheetsEnabled()) return { clip: clipName };

  const dur = Math.max(0.3, to - from);
  const n = Math.min(24, Math.max(4, Math.round(dur * 7)));
  const rows = Math.ceil(n / 4);
  const label = hasFont
    ? `,drawtext=fontfile='${FONT}':text='%{pts\\:flt\\:${from.toFixed(2)}}s':x=8:y=8:fontsize=28:fontcolor=yellow:box=1:boxcolor=black@0.6`
    : '';
  const sheetName = `${base}.png`;
  ff([
    '-i',
    clipPath,
    '-vf',
    `fps=${(n / dur).toFixed(3)},scale=480:-2${label},tile=4x${rows}`,
    '-frames:v',
    '1',
    join(outDir, sheetName),
  ]);
  return { clip: clipName, sheet: sheetName, labelled: hasFont };
}

/**
 * Clip cận cảnh (`MOTION_FOCUS`): cắt `from`–`to`, crop khung `w×h` tại (x, y), phóng về `outW` rộng,
 * làm chậm `slow` lần; kèm ảnh ghép 4×3 (không nhãn). Ném lỗi nếu ffmpeg lỗi.
 */
export function cutFocus(
  video: string,
  outDir: string,
  base: string,
  from: number,
  to: number,
  crop: { w: number; h: number; track: { t: number; x: number; y: number }[] },
  slow = 2,
  outW = 1280,
  /** Đoạn (giây trong clip đã làm chậm) lấy ảnh ghép; mặc định cả clip. */
  sheetRange?: { from: number; dur: number },
): ClipResult {
  const clipName = `${base}.mp4`;
  const clipPath = join(outDir, clipName);
  const ff = (args: string[]) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
  const { w, h, track } = crop;
  // Toạ độ góc crop nội suy tuyến tính theo giây của clip (`t` trong biểu thức crop), giữ nguyên ngoài đầu mút.
  const lerpExpr = (k: 'x' | 'y') => {
    const pts = track.map((p) => [p.t, p[k]] as const);
    let e = `${pts[pts.length - 1]![1].toFixed(1)}`;
    for (let i = pts.length - 2; i >= 0; i--) {
      const [t0, v0] = pts[i]!;
      const [t1, v1] = pts[i + 1]!;
      e = `if(lt(t,${t1.toFixed(3)}),${v0.toFixed(1)}+(${(v1 - v0).toFixed(2)})*(t-${t0.toFixed(3)})/${Math.max(0.001, t1 - t0).toFixed(3)},${e})`;
    }
    return `if(lt(t,${pts[0]![0].toFixed(3)}),${pts[0]![1].toFixed(1)},${e})`;
  };
  ff([
    '-ss',
    from.toFixed(2),
    '-to',
    to.toFixed(2),
    '-i',
    video,
    '-vf',
    `crop=${w}:${h}:'${lerpExpr('x')}':'${lerpExpr('y')}',scale=${outW}:-2:flags=lanczos,setpts=${slow}*PTS`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-an',
    clipPath,
  ]);
  const sheetName = `${base}.png`;
  ff([
    ...(sheetRange ? ['-ss', sheetRange.from.toFixed(2), '-t', sheetRange.dur.toFixed(2)] : []),
    '-i',
    clipPath,
    '-vf',
    `fps=${(12 / (sheetRange?.dur ?? (to - from) * slow)).toFixed(3)},scale=640:-2,tile=3x4`,
    '-frames:v',
    '1',
    join(outDir, sheetName),
  ]);
  return { clip: clipName, sheet: sheetName };
}

/**
 * Clip cận cảnh quanh các khung có `focus` (đỡ bóng → `do-bong-N`, lấy đà ném biên → `nem-bien-lay-da-N`).
 * `videoStart` = giờ tường lúc video bắt đầu. Trả về các dòng ghi chú cho báo cáo.
 */
export function cutFocusClips(
  frames: readonly MotionFrame[],
  video: string,
  outDir: string,
  videoStart: number,
  view: { width: number; height: number },
  kinds: readonly string[],
  maxReceive: number,
  errors: string[],
): string[] {
  const notes: string[] = [];
  const toVideo = (t: number) => Math.max(0, (t - videoStart) / 1000);
  const w = Math.round(view.width / 5 / 2) * 2;
  const h = Math.round((w * 9) / 16 / 2) * 2;
  for (const kind of kinds) {
    const maxLen = kind === 'receive' ? 1600 : 4000;
    const evs: MotionFrame[][] = [];
    for (const f of frames) {
      if (f.focus?.kind !== kind || f.covered || f.mode !== 'live') continue;
      const last = evs[evs.length - 1];
      if (last && f.t - last[last.length - 1]!.t < 1000 && f.t - last[0]!.t < maxLen) last.push(f);
      else evs.push([f]);
    }
    const name =
      {
        receive: 'do-bong',
        turn: 'quay-dau',
        walk: 'di-bo',
        run: 'chay-dang-1',
        run_alt: 'chay-dang-2',
      }[kind] ?? 'nem-bien-lay-da';
    const multi = kind !== 'throw';
    const pick = evs.filter((e) => e.length > 5).slice(0, multi ? maxReceive : 1);
    pick.forEach((e, i) => {
      const t0 = toVideo(e[0]!.t);
      const t1 = toVideo(e[e.length - 1]!.t);
      const from = Math.max(0, t0 - 0.4);
      const to = kind === 'receive' ? t0 + 1.4 : Math.min(t1 + 0.3, t0 + 3.5);
      // Góc crop bám cầu thủ: một điểm mỗi ≥0.12 s trong đoạn cắt, kẹp trong khung hình.
      const track: { t: number; x: number; y: number }[] = [];
      for (const f of e) {
        const t = toVideo(f.t) - from;
        if (t < 0 || t > to - from || (track.length && t - track[track.length - 1]!.t < 0.12))
          continue;
        track.push({
          t,
          x: Math.max(0, Math.min(view.width - w, f.focus!.sx * view.width - w / 2)),
          y: Math.max(0, Math.min(view.height - h, f.focus!.sy * view.height - h * 0.5)),
        });
      }
      const base = `${name}-${i + 1}`;
      try {
        // Đỡ bóng: ảnh ghép dày quanh lúc chạm (0.4 s thật sau t0, chậm 2x).
        const r = cutFocus(
          video,
          outDir,
          base,
          from,
          to,
          { w, h, track },
          2,
          1280,
          kind === 'receive' ? { from: 0.6, dur: 1.2 } : undefined,
        );
        notes.push(
          `- ${base}: ${e[0]!.focus!.id} tick ${e[0]!.tick} @${t0.toFixed(1)}s · ${r.clip} · ${r.sheet}`,
        );
      } catch (err) {
        errors.push(`ffmpeg lỗi (${base}): ${String(err)}`);
      }
    });
    notes.push(`(${kind}: ${evs.length} sự kiện trong log)`);
  }
  return notes;
}
