/**
 * Cầu thủ dùng model Mixamo (task 5.18d): nạp `public/models/player.glb` do `pnpm assets` sinh ra
 * (không commit — giấy phép Mixamo). Thiếu file thì `loadPlayerModel` trả null và trận giữ cầu thủ
 * khối tạm. Mỗi cầu thủ là một bản sao skeleton + `AnimationMixer`; chọn clip ở `render/animation.ts`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  CRUYFF_STARS,
  TICK_RATE,
  skillStars,
  type MatchState,
  type PlayerState,
  type TeamSide,
} from '@pitch/sim';
import { AVATAR_FACE_WIDTHS, avatarBuild, avatarSpec } from '@pitch/shared';
import {
  baseClip,
  celebrateClipFor,
  diveClip,
  heldBall,
  locomotionFor,
  turnClipFor,
  withFoot,
  TURN_180_MIN,
  TURN_MIN,
  WALK_MAX_SPEED,
  type ClipName,
  type ClipSpeeds,
  type HeldBall,
  type FootedClip,
  type TrickClip,
} from '../render/animation';
import type { Foot, FootContact } from '../render/dribble';
import { KIT_REGION_BOUNDS, REGION, kitColors } from '../render/kit';
import { COLORS } from '../render/colors';
import { playerNumber } from '../render/view';
import { headingFromFacing, numberTexture } from './actors';

export const PLAYER_MODEL_URL = '/models/player.glb';

export interface PlayerModel {
  scene: THREE.Object3D;
  clips: ReadonlyMap<string, THREE.AnimationClip>;
  /** Tốc độ bước đo lúc `pnpm assets` (extras của node `Player`); file cũ không có thì rỗng. */
  speeds: ClipSpeeds;
  /** Đường xoay người + bóng của các động tác rê (F21); file cũ không có. */
  tricks?: Partial<Record<TrickClip, TrickTrack>>;
}

let cached: Promise<PlayerModel | null> | null = null;

/**
 * Nạp model; null nếu chưa có file (máy chưa chạy `pnpm assets`) hoặc file hỏng. Kết quả dùng chung
 * giữa các trận trong cùng tab (tải + parse + `tagBodyRegions` chỉ một lần); mỗi trận `cloneSkinned`
 * từ bản này và không dispose nó. Kết quả null không cache để lần sau thử lại.
 */
export function loadPlayerModel(): Promise<PlayerModel | null> {
  cached ??= fetchPlayerModel().then((m) => {
    if (!m) cached = null;
    return m;
  });
  return cached;
}

async function fetchPlayerModel(): Promise<PlayerModel | null> {
  const res = await fetch(PLAYER_MODEL_URL).catch(() => null);
  if (!res?.ok) return null;
  const buf = await res.arrayBuffer();
  // Dev server có thể trả index.html thay cho file thiếu: kiểm tra chữ ký GLB.
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
  if (magic !== 'glTF') return null;
  try {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
    let speeds: ClipSpeeds = {};
    let tricks: PlayerModel['tricks'];
    gltf.scene.traverse((o) => {
      const u = o.userData as { clipSpeeds?: ClipSpeeds; tricks?: PlayerModel['tricks'] };
      if (u.clipSpeeds) speeds = u.clipSpeeds;
      if (u.tricks) tricks = u.tricks;
    });
    tagBodyRegions(gltf.scene);
    const clips = new Map(gltf.animations.map((a) => [a.name, a]));
    return { scene: gltf.scene, clips, speeds, tricks };
  } catch {
    return null;
  }
}

/**
 * Gắn thuộc tính `aRestPos` (toạ độ ở tư thế gốc chữ T, mét) để fragment shader phân vùng
 * áo/quần/tất/da/tóc/giày sắc nét từng pixel mà không bị nội suy nhầm qua các vùng trung gian.
 * Geometry dùng chung cho mọi bản sao nên chỉ tính một lần lúc nạp.
 */
function tagBodyRegions(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    o.skeleton.update();
    const count = (o.geometry as THREE.BufferGeometry).getAttribute('position').count;
    const restPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      restPos[i * 3] = v.x;
      restPos[i * 3 + 1] = v.y;
      restPos[i * 3 + 2] = v.z;
    }
    o.geometry.setAttribute('aRestPos', new THREE.BufferAttribute(restPos, 3));
  });
}

const f32 = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

const REGION_GLSL = (() => {
  const b = KIT_REGION_BOUNDS;
  return `int bodyRegionFrag(vec3 p) {
  float ax = abs(p.x);
  float y = p.y;
  float z = p.z;
  if (ax > ${f32(b.shoulderX)} && y > ${f32(b.sleeveArmMinY)}) {
    return ax < ${f32(b.sleeveEndX)} ? ${REGION.shirt} : ${REGION.skin};
  }
  float hairY = max(${f32(b.hairBackMinY)}, ${f32(b.hairY)} + min(0.0, z) * ${f32(b.hairBackSlope)});
  if (y > hairY) return ${REGION.hair};
  float neckDist = length(vec2(p.x, (z - ${f32(b.neckCenterZ)}) * ${f32(b.neckScaleZ)}));
  if (y > ${f32(b.headY)} || (y > ${f32(b.collarY)} && neckDist < ${f32(b.neckRadius)})) {
    return ${REGION.skin};
  }
  if (y > ${f32(b.waistY)}) return ${REGION.shirt};
  if (y > ${f32(b.shortsHemY)}) return ${REGION.shorts};
  if (y > ${f32(b.sockTopY)}) return ${REGION.skin};
  if (y > ${f32(b.bootTopY)}) return ${REGION.socks};
  return ${REGION.boots};
}`;
})();

/** Màu mắt (vùng 6 của lưới Blender, ngoài bảng màu đội): gần đen. */
const EYE_RGB = '0.04, 0.03, 0.03';

/** Material tô màu theo vùng: bảng màu `palette` (thứ tự REGION) đè lên màu gốc, chiếu sáng per-pixel. */
function kitMaterial(palette: readonly number[]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.04 });
  const pal = palette.map((c) => new THREE.Color(c));
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPal = { value: pal };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aRestPos;
attribute float _aregion;
varying vec3 vRestPos;
varying float vRegion;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vRestPos = aRestPos;
vRegion = _aregion;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uPal[${pal.length}];
varying vec3 vRestPos;
varying float vRegion;
${REGION_GLSL}
vec3 kitColor() {
  // Lưới Blender (F8) ghi vùng + 1 vào aRegion; lưới Y Bot không có (0) thì đoán vùng theo độ cao.
  int r = vRegion > 0.5 ? int(vRegion - 0.5) : bodyRegionFrag(vRestPos);
  return r >= ${pal.length} ? vec3(${EYE_RGB}) : uPal[r];
}`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( kitColor(), opacity );',
      );
  };
  // Mọi bộ quần áo cùng một chương trình shader, chỉ khác uniform.
  m.customProgramCacheKey = () => 'kit-std';
  return m;
}

interface OneShot {
  /** Bắt đầu từ giây này của clip. */
  start: number;
  /** Phát nhanh chừng này lần. */
  speed: number;
  /** Clip nối tiếp ngay sau (ngã → đứng dậy). */
  next?: ClipName;
  /** Dùng hoạt ảnh của clip khác (vấp = đoạn đầu của ngã). */
  source?: ClipName;
  /** Dừng ở giây này của clip rồi trả về chạy/đứng. */
  stop?: number;
  /** Model cũ (chưa chạy lại `pnpm assets`) thiếu clip này thì phát clip thay thế. */
  fallback?: ClipName;
}

/**
 * Clip một lần. Sim cho bóng đi ngay lúc bấm nên `start` cắt đoạn chạy đà, chừa lại nhịp vung chân
 * ngắn trước lúc chạm (đo tốc độ bàn chân): chuyền chạm ~0,23 s, sút ~0,45 s, phạt đền ~0,75 s.
 * Xoạc nằm xuống ~0,5 s, nằm tới ~0,95 s, đứng dậy xong 1,77 s — phát vừa khung 1,2 s sim khoá
 * (`TACKLE_RECOVERY_TICKS`); ngã + đứng dậy vừa 1,5 s (`VICTIM_FALL_TICKS`).
 * Ném biên: hai tay giơ bóng qua đầu 1,0–1,5 s, thả bóng ~1,55 s — chờ ném thì đứng ở 1,2 s
 * (`THROW_IN_HOLD_SEC`), ném thì phát từ nhịp vung ra trước.
 * Thủ môn: sim lấy đà KEEPER_WINDUP_TICKS (0,5 s) rồi mới nhả bóng, clip phát từ lúc bắt đầu lấy đà
 * nên `start` = khung chạm − 0,5 s × `speed`: ném rời tay ~1,55 s, phát bóng chạm chân ~2,12 s.
 */
const ONE_SHOT: Partial<Record<ClipName, OneShot>> = {
  pass: { start: 0.1, speed: 1.5 },
  // Chuyền chân phải gốc: chạm ~0,43 s.
  pass_alt: { start: 0, speed: 1.5, fallback: 'pass' },
  shot: { start: 0.3, speed: 1.6 },
  penalty: { start: 0.6, speed: 1.5 },
  header: { start: 0.45, speed: 1.3 },
  // Đầu chạm bóng ~0,56 s; phần sau đứng chờ dài nên cắt ở 1,6 s.
  header_alt: { start: 0.15, speed: 1.3, stop: 1.6, fallback: 'header' },
  // Móc bóng: bàn chân nhanh nhất ~0,77 s; sim cho bóng đi ngay nên bỏ đoạn bật người lên.
  scissor: { start: 0.62, speed: 1.2, fallback: 'shot' },
  throw_in: { start: 1.4, speed: 1.3 },
  tackle: { start: 0, speed: 1.5 },
  trip: { start: 0, speed: 1.5, next: 'get_up' },
  stumble: { start: 0, speed: 1.2, source: 'trip', stop: 0.35 },
  get_up: { start: 0.4, speed: 2.4 },
  // Bắt bóng phát lúc sim đã ôm bóng: `start` = lúc hai tay khép − ~0,15 s × `speed` (đo ở `pnpm assets`).
  gk_scoop: { start: 0.45, speed: 1.2, fallback: 'gk_catch' },
  gk_catch_low: { start: 0.22, speed: 1.2, fallback: 'gk_catch' },
  gk_catch: { start: 0.1, speed: 1.2 },
  gk_catch_high: { start: 0.65, speed: 1.2, fallback: 'gk_catch' },
  // Bật nhảy bắt bóng bổng: hai tay khép trên đầu ~1,49 s (bỏ đoạn chạy lên vì hông đã ghim).
  gk_catch_leap: { start: 1.1, speed: 1.6, fallback: 'gk_catch_high' },
  // Đổ người sát cỏ: tay chạm bóng ~0,85 s, phát sớm như bay người (~0,4 s sau khi bắt đầu lao).
  gk_block_left: { start: 0.3, speed: 1.4, fallback: 'gk_dive_left' },
  gk_block_right: { start: 0.3, speed: 1.4, fallback: 'gk_dive_right' },
  gk_block_alt_left: { start: 0.5, speed: 1.4, fallback: 'gk_block_left' },
  gk_block_alt_right: { start: 0.5, speed: 1.4, fallback: 'gk_block_right' },
  // Thủng lưới: bóng đã qua, nhảy với cao nhất (0,73 s) ngay sau đó.
  gk_miss: { start: 0.45, speed: 1.3 },
  gk_dive_left: { start: 0.35, speed: 1.4 },
  gk_dive_right: { start: 0.35, speed: 1.4 },
  // Bay người vươn cao: chế từ clip bay người (`pnpm assets`), cùng nhịp.
  gk_dive_high_left: { start: 0.35, speed: 1.4, fallback: 'gk_dive_left' },
  gk_dive_high_right: { start: 0.35, speed: 1.4, fallback: 'gk_dive_right' },
  gk_throw: { start: 0.9, speed: 1.3 },
  gk_kick: { start: 1.47, speed: 1.3 },
  // Clip Blender: `start` = lúc chạm bóng − ~0,05 s × `speed` (sim cho bóng đi ngay lúc phát clip).
  pass_short: { start: 0.37, speed: 1.3, fallback: 'pass' },
  pass_long: { start: 0.5, speed: 1.2, fallback: 'pass' },
  cross: { start: 0.37, speed: 1.2, fallback: 'pass' },
  backheel: { start: 0.23, speed: 1.2, fallback: 'pass' },
  shot_power: { start: 0.47, speed: 1.2, fallback: 'shot' },
  shot_finesse: { start: 0.44, speed: 1.2, fallback: 'shot' },
  volley: { start: 0.46, speed: 1.2, fallback: 'shot' },
  bicycle: { start: 0.69, speed: 1.2, next: 'get_up', fallback: 'scissor' },
  header_jump: { start: 0.59, speed: 1.2, fallback: 'header' },
  header_dive: { start: 0.42, speed: 1.2, next: 'get_up', fallback: 'header' },
  // Sim xử lý cú tắc đứng 0,3 s sau khi ra chân: đúng lúc mũi chân tới bóng (khung 11).
  poke: { start: 0, speed: 1.1, fallback: 'pass' },
  tackle_slide: { start: 0.2, speed: 1.3, fallback: 'tackle' },
  trip_roll: { start: 0.12, speed: 1.2, next: 'get_up', fallback: 'trip' },
  gk_catch_alt: { start: 0.2, speed: 1.1, fallback: 'gk_catch_high' },
  gk_dive_alt_left: { start: 0.13, speed: 1.3, fallback: 'gk_dive_left' },
  gk_dive_alt_right: { start: 0.13, speed: 1.3, fallback: 'gk_dive_right' },
  gk_dive_high_alt_left: { start: 0.13, speed: 1.3, fallback: 'gk_dive_high_left' },
  gk_dive_high_alt_right: { start: 0.13, speed: 1.3, fallback: 'gk_dive_high_right' },
  gk_spread_left: { start: 0.17, speed: 1.3, fallback: 'gk_block_left' },
  gk_spread_right: { start: 0.17, speed: 1.3, fallback: 'gk_block_right' },
  gk_claim: { start: 0.4, speed: 1.2, fallback: 'gk_catch_leap' },
  // Sim nhả bóng sau 0,5 s lấy đà: đúng lúc tay ném tới trước (khung 18).
  gk_throw_alt: { start: 0.02, speed: 1.1, fallback: 'gk_throw' },
  // Clip quay (hông đã bỏ phần xoay dọc ở `pnpm assets`, web tự xoay người): phát nhanh để không trễ điều khiển.
  walk_turn_left: { start: 0, speed: 1.6 },
  walk_turn_right: { start: 0, speed: 1.6 },
  walk_turn_180: { start: 0, speed: 1.5 },
  run_turn_left: { start: 0, speed: 1.3 },
  run_turn_right: { start: 0, speed: 1.3 },
  run_turn_180: { start: 0, speed: 1.3 },
  // Đỡ bóng bằng clip thật; bóng nội suy vào chân 0,15 s (`RECEIVE_UP_SEC`) nên `start` chọn để chân
  // chạm bóng ~0,15–0,2 s sau khi phát (đo chân lên đỉnh): receive ~1,1 s, stall ~0,4 s, gối ~0,5 / 0,3 s.
  receive: { start: 0.85, speed: 1.3, stop: 1.6 },
  stall: { start: 0.1, speed: 1.5, stop: 0.9 },
  stall_alt: { start: 0.1, speed: 1.5, stop: 0.9 },
  knee_trap: { start: 0.15, speed: 1.8 },
  knee_trap_alt: { start: 0.05, speed: 1.4 },
  // Clip Mixamo dài 6,2 s: chỉ lấy đoạn đấm tay rồi vung hai tay lên, vừa quãng dừng 2 s.
  celebrate_rally: { start: 1.2, speed: 1.15, stop: 3.5 },
};
/** Clip quay: đang phát thì xoay người chậm hơn (khớp bước quay của clip) và không phát thêm clip quay. */
const TURN_CLIPS = new Set<ClipName>([
  'walk_turn_left',
  'walk_turn_right',
  'walk_turn_180',
  'run_turn_left',
  'run_turn_right',
  'run_turn_180',
]);
const TURN_RATE_CLIP = 7;
/** Thân còn lệch ít hơn chừng này (rad) là quay xong. */
const TURN_DONE = 0.6;
/** Clip bước (đi / jog / chạy) phải phát ít nhất chừng này (s) mới đổi sang clip bước khác. */
const STRIDE_DWELL_SEC = 0.5;
/** Sau mỗi clip quay nghỉ chừng này (s) mới được quay tiếp. */
const TURN_COOLDOWN_SEC = 0.5;
/** Đổi hướng gấp chỉ tính khi vừa di chuyển trong chừng này (s) — vận tốc sim qua 0 lúc quay đầu. */
const TURN_RECENT_SEC = 0.4;
/** Tốc độ (m/s) coi là đang di chuyển để có thể quay. */
const TURN_MIN_SPEED = 1.2;
const RECEIVE_CLIPS = new Set<ClipName>([
  'receive',
  'stall',
  'stall_alt',
  'knee_trap',
  'knee_trap_alt',
]);
const FADE_SEC = 0.15;
/** Clip có bản thay thế: phát xen kẽ để động tác lặp lại không giống hệt nhau. */
const ALTERNATES: Partial<Record<ClipName, readonly ClipName[]>> = {
  pass: ['pass_alt', 'pass_short'],
  pass_l: ['pass_alt_l', 'pass_short_l'],
  header: ['header_alt'],
  tackle: ['tackle_slide'],
  tackle_l: ['tackle_slide_l'],
  trip: ['trip_roll'],
  gk_block_left: ['gk_block_alt_left'],
  gk_block_right: ['gk_block_alt_right'],
  gk_catch_high: ['gk_catch_alt'],
  gk_catch_leap: ['gk_claim'],
  gk_dive_left: ['gk_dive_alt_left'],
  gk_dive_right: ['gk_dive_alt_right'],
  gk_dive_high_left: ['gk_dive_high_alt_left'],
  gk_dive_high_right: ['gk_dive_high_alt_right'],
  gk_throw: ['gk_throw_alt'],
};
/** Tốc độ phát clip một lần dao động ±chừng này (tỉ lệ) giữa các lần. */
const SPEED_JITTER = 0.08;
/** Clip nằm sân: sim đã cho chạy lại (hết khoá, bóng sống) mà còn phát thì cắt về chạy. */
const GROUNDED = new Set<ClipName>([
  'tackle',
  'tackle_slide',
  'trip',
  'trip_roll',
  'get_up',
  'volley',
  'bicycle',
  'header_dive',
]);
const MOVING_SPEED = 1;
/** Clip chạy tiến (cùng kiểu chu kỳ bước): đổi qua lại thì giữ pha. */
const STRIDE = new Set<ClipName>(['walk', 'jog', 'run', 'run_alt', 'dribble_slow', 'dribble_fast']);
/** Khung của clip `throw_in` giữ nguyên lúc chờ ném: hai tay cầm bóng trên đầu. */
const THROW_IN_HOLD_SEC = 1.2;
/** Khung cuối của clip `gk_catch`: hai tay khép ôm bóng trước ngực (đo: hai cổ tay cách 0,26 m, cao ~1 m). */
const KEEPER_HOLD_SEC = 0.9;
/** Hai bàn tay gần hơn chừng này (m) thì bóng nằm giữa hai tay; xa hơn thì kẹp bên tay phải. */
const TWO_HAND_GRIP = 0.45;
/** Bóng lệch khỏi cổ tay ra ngoài chừng này (m) để nằm trong lòng bàn tay, không lún vào người. */
const PALM_OFFSET = 0.12;
/** Tốc độ xoay người về hướng mặt (1/s), tránh giật khi sim đổi hướng tức thì. */
const TURN_RATE = 12;
/** Đang chạy: tốc độ phải ở mức đứng liên tục chừng này (s) mới đổi sang idle — quay đầu làm vận tốc qua 0 trong 80–270 ms (C5 G1). */
const IDLE_ENTER_SEC = 0.3;
const IDLE_CLIPS = new Set<ClipName | undefined>(['idle', 'gk_idle', 'jockey', 'shield', 'gk_set']);
/** Đứng kèm người có bóng trong tầm này (m) thì hạ thấp trọng tâm; bị áp sát từ sau trong tầm này thì che bóng. */
const JOCKEY_RANGE = 5;
const SHIELD_RANGE = 1.8;
/** Bóng cách thủ môn dưới mức này (m) thì vào tư thế sẵn sàng. */
const GK_SET_RANGE = 28;
/** Đang ở dáng nào thì tầm của dáng đó rộng thêm chừng này lần, khỏi đổi qua lại ở ngưỡng. */
const STANCE_KEEP = 1.2;

/** Dáng đứng theo tình huống: che bóng, kèm người, thủ môn sẵn sàng; không thì dáng nghỉ thường. */
export function idleClipFor(
  p: PlayerState,
  state: MatchState,
  current?: ClipName,
): ClipName | null {
  const range = (clip: ClipName, m: number) => (current === clip ? m * STANCE_KEEP : m);
  if (state.phase !== 'play' || state.deadPause || p.id === state.ballOwnerId) {
    if (state.phase !== 'play' || state.deadPause || p.position === 'GK') return null;
    const pressed = state.players.some((o) => {
      const d = { x: o.pos.x - p.pos.x, y: o.pos.y - p.pos.y };
      const near = o.team !== p.team && Math.hypot(d.x, d.y) < range('shield', SHIELD_RANGE);
      return near && d.x * p.facing.x + d.y * p.facing.y < 0;
    });
    return pressed ? 'shield' : null;
  }
  const { ball } = state;
  const dist = Math.hypot(ball.pos.x - p.pos.x, ball.pos.y - p.pos.y);
  if (p.position === 'GK') return dist < range('gk_set', GK_SET_RANGE) ? 'gk_set' : null;
  const owner = state.players.find((o) => o.id === state.ballOwnerId);
  return owner && owner.team !== p.team && dist < range('jockey', JOCKEY_RANGE) ? 'jockey' : null;
}

/** Đường xoay người và bóng của một động tác (ghi ở `pnpm assets`). */
export interface TrickTrack {
  fps: number;
  /** Góc đổi hướng của clip (độ, trái dương). */
  angle: number;
  /** Góc xoay người từng khung (độ). */
  yaw: number[];
  /** Bóng so với người theo hướng lúc vào: (trái, trước, cao tâm bóng) từng khung, mét. */
  ball: number[];
}
interface Trick {
  clip: ClipName;
  action: THREE.AnimationAction;
  track: TrickTrack;
  /** 1 = làm bên trái như bản gốc, −1 = bản lật gương. */
  side: 1 | -1;
  /** Hướng người lúc vào và góc cần đổi (rad). */
  from: number;
  turn: number;
}
const CUT_START = 0.1;
const CUT_SPEED = 1.35;
const CRUYFF_START = 0.13;
const CRUYFF_SPEED = 1.2;
/** Khung bóng chạm ngực trong clip `chest` là 0,53 s. */
const CHEST_START = 0.48;
const CHEST_SPEED = 1.35;
/** Bóng tới cao hơn mức này (m) thì đỡ bằng ngực. */
const CHEST_MIN_Z = 0.95;
/** Hướng chạy lệch hướng ra của động tác quá chừng này (rad) thì bỏ động tác. */
const TRICK_MAX_OFF = 1.1;

/** Số áo cách mặt lưng chừng này (cm) để không chìm vào áo khi lưng gập theo clip. */
const PLATE_GAP = 1.2;

/**
 * Số áo ôm theo lưng: lưới chia ô trong hệ toạ độ xương Spine2 (cm, −Z là phía sau), mỗi đỉnh bắn tia
 * vào lưng của model gốc (tư thế nghỉ) ở dáng `build`. Đỉnh bắn trượt lấy độ sâu trung vị.
 */
export function backPlateGeometry(scene: THREE.Object3D, build: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(26, 26, 8, 8).rotateY(Math.PI).translate(0, 1, -16);
  const spine = scene.getObjectByName('mixamorigSpine2');
  if (!spine) return geo;
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  // Tính đỉnh theo xương + dáng một lần rồi bắn tia vào lưới tĩnh: raycast thẳng SkinnedMesh tính lại
  // xương cho từng tam giác ở từng tia, treo trang ~0,7 s mỗi dáng lúc vào trận.
  const body: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh) || /^(hair|beard)_/.test(o.name)) return;
    const i = o.morphTargetDictionary?.build_heavy;
    if (i !== undefined) o.morphTargetInfluences![i] = build;
    o.skeleton.update();
    const src = o.geometry.getAttribute('position');
    const baked = new THREE.BufferAttribute(new Float32Array(src.count * 3), 3);
    for (let k = 0; k < src.count; k++) {
      o.getVertexPosition(k, v);
      baked.setXYZ(k, v.x, v.y, v.z);
    }
    // Trả model gốc về dáng thường (bản sao chép cả influence).
    if (i !== undefined) o.morphTargetInfluences![i] = 0;
    const mesh = new THREE.Mesh(
      new THREE.BufferGeometry().setAttribute('position', baked).setIndex(o.geometry.index),
      o.material,
    );
    mesh.matrixWorld.copy(o.matrixWorld);
    body.push(mesh);
  });
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const dir = new THREE.Vector3(0, 0, 1).transformDirection(spine.matrixWorld);
  const ray = new THREE.Raycaster();
  const depth = Array.from({ length: pos.count }, (_, i) => {
    ray.set(spine.localToWorld(v.set(pos.getX(i), pos.getY(i), -60)), dir);
    const hit = ray.intersectObjects(body, false)[0];
    return hit ? spine.worldToLocal(v.copy(hit.point)).z - PLATE_GAP : null;
  });
  const hits = depth.filter((z) => z !== null).sort((a, b) => a - b);
  const median = hits[Math.floor(hits.length / 2)] ?? -16;
  depth.forEach((z, i) => pos.setZ(i, z ?? median));
  return geo;
}

/** Material dùng chung cho mọi cầu thủ cùng bộ màu (áo, quần, tất, da, tóc). */
export class ModelMaterials {
  private readonly kits = new Map<string, THREE.MeshStandardMaterial>();
  private readonly plates = new Map<number, THREE.BufferGeometry>();

  /** Lưới số áo theo dáng người, dựng một lần mỗi dáng (một trận dùng một model). */
  plate(scene: THREE.Object3D, build: number): THREE.BufferGeometry {
    let g = this.plates.get(build);
    if (!g) {
      g = backPlateGeometry(scene, build);
      this.plates.set(build, g);
    }
    return g;
  }

  kit(palette: readonly number[]): THREE.MeshStandardMaterial {
    const key = palette.join(',');
    let m = this.kits.get(key);
    if (!m) {
      m = kitMaterial(palette);
      this.kits.set(key, m);
    }
    return m;
  }

  dispose(): void {
    for (const m of this.kits.values()) m.dispose();
    this.kits.clear();
    for (const g of this.plates.values()) g.dispose();
    this.plates.clear();
  }
}

/** Xương hông + chân (Mixamo). Track của chúng thuộc "thân dưới"; còn lại là thân trên. */
const LOWER_BONE = /^mixamorig(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End))\./;

/** Bản clip chỉ giữ track thân dưới (`lower`) hoặc thân trên (`!lower`) — để trộn theo phần cơ thể. */
export function maskClip(clip: THREE.AnimationClip, lower: boolean): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => LOWER_BONE.test(t.name) === lower);
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** Clip di chuyển được lọc lấy chân cho người ném biên lấy đà (bóng giữ trên đầu). */
const CARRY_LOWER = [
  'idle',
  'gk_idle',
  'walk',
  'jog',
  'run',
  'run_alt',
  'jog_back',
  'strafe_left',
  'strafe_right',
  'jog_diag_fwd_left',
  'jog_diag_fwd_right',
  'jog_diag_back_left',
  'jog_diag_back_right',
] as const;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const tmpHand = new THREE.Vector3();
const isThrowing = (held: HeldBall | null, p: PlayerState) =>
  held?.grip === 'throw_in' && held.playerId === p.id;

/** Đỡ bóng dựng bằng code (model Mixamo không có clip): thời lượng các pha của đường cong biên độ (giây). */
// Bóng nội suy vào chân trong 0,15 s (sim RECEIVE_TICKS): chân lên đỉnh đúng lúc bóng tới.
export const RECEIVE_UP_SEC = 0.15;
export const RECEIVE_HOLD_SEC = 0.08;
export const RECEIVE_DOWN_SEC = 0.25;
/** Bóng cao hơn mức này (m) → đỡ bằng đùi, không thì má trong (khớp `ReceiveEvent.z`). */
export const RECEIVE_THIGH_Z = 0.5;
/** Nhanh hơn mức này (m/s) lúc nhận bóng thì không phát clip đỡ đứng (xem `receive`). */
export const RECEIVE_CLIP_MAX_SPEED = 2.5;

/** Clip đỡ bóng theo độ cao `z` (m) và chân; `seed` chọn biến thể tất định (bóng cao → gối, thấp → má trong / giữ bóng). */
export function receiveClipFor(z: number, foot: 'left' | 'right', seed: number): ClipName {
  const kinds: readonly FootedClip[] =
    z > RECEIVE_THIGH_Z ? ['knee_trap', 'knee_trap_alt'] : ['receive', 'stall', 'stall_alt'];
  return withFoot(kinds[seed % kinds.length]!, foot);
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** Biên độ 0..1 theo giây kể từ lúc chạm: lên nhanh, giữ ngắn, hạ chậm; ngoài khoảng thì 0. */
export function receiveAmp(t: number): number {
  if (t <= 0) return 0;
  if (t < RECEIVE_UP_SEC) return smooth(t / RECEIVE_UP_SEC);
  if (t < RECEIVE_UP_SEC + RECEIVE_HOLD_SEC) return 1;
  const d = (t - RECEIVE_UP_SEC - RECEIVE_HOLD_SEC) / RECEIVE_DOWN_SEC;
  return d >= 1 ? 0 : 1 - smooth(d);
}

export const RECEIVE_TOTAL_SEC = RECEIVE_UP_SEC + RECEIVE_HOLD_SEC + RECEIVE_DOWN_SEC;

/** Góc xoay phụ (rad) cho chân đỡ + thân. `s` = +1 chân trái, −1 chân phải ở trục y/z (xương Mixamo đối xứng gương). */
export interface ReceivePose {
  upLeg: readonly [x: number, y: number, z: number];
  leg: number;
  footZ: number;
  spine: number;
}

/** Kiểu đỡ theo độ cao bóng; trục đã đo trên player.glb: x âm = nhấc/gập về trước, y/z dương = ra ngoài (chân trái). */
export function receivePose(z: number): ReceivePose {
  return z > RECEIVE_THIGH_Z
    ? { upLeg: [-1.05, 0, 0], leg: -0.9, footZ: 0, spine: -0.12 }
    : { upLeg: [-0.7, 0.7, 0.4], leg: -0.4, footZ: 0.55, spine: 0.14 };
}

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const tmpQ = new THREE.Quaternion();
/** Cộng xoay quanh trục của khung cha (cùng không gian với `rotation.x +=` đã đo). */
function addRot(o: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number): void {
  if (o && angle !== 0) o.quaternion.premultiply(tmpQ.setFromAxisAngle(axis, angle));
}

/** Mu bàn chân (khớp ngón) tới tâm bóng lúc chạm (m). */
const TOE_TO_BALL = 0.16;
const CONTACT_SAMPLES = 40;
type ClipContact = Omit<FootContact, 'sec'> & { time: number };
const contactCache = new WeakMap<PlayerModel, Map<string, ClipContact[]>>();

/**
 * Lúc và chỗ mỗi bàn chân chạm bóng trong từng clip bước: chân vươn xa nhất về trước mà vẫn sát cỏ.
 * Đo một lần mỗi model trên một bản sao đứng ở gốc toạ độ.
 */
export function strideContacts(model: PlayerModel): Map<string, ClipContact[]> {
  const cached = contactCache.get(model);
  if (cached) return cached;
  const out = new Map<string, ClipContact[]>();
  contactCache.set(model, out);
  const root = cloneSkinned(model.scene);
  const toes = (['left', 'right'] as const).map(
    (foot) =>
      [
        foot,
        root.getObjectByName(`mixamorig${foot === 'left' ? 'Left' : 'Right'}ToeBase`),
      ] as const,
  );
  const mixer = new THREE.AnimationMixer(root);
  const v = new THREE.Vector3();
  for (const name of STRIDE) {
    const clip = model.clips.get(name);
    if (!clip) continue;
    const action = mixer.clipAction(clip).play();
    const best = new Map<Foot, ClipContact & { score: number }>();
    for (let i = 0; i < CONTACT_SAMPLES; i++) {
      const time = (i / CONTACT_SAMPLES) * clip.duration;
      mixer.setTime(time);
      root.updateMatrixWorld(true);
      for (const [foot, toe] of toes) {
        if (!toe) continue;
        toe.getWorldPosition(v);
        const score = v.z - v.y;
        if (score <= (best.get(foot)?.score ?? -Infinity)) continue;
        best.set(foot, { foot, time, ahead: v.z + TOE_TO_BALL, side: v.x, score });
      }
    }
    action.stop();
    if (best.size) out.set(name, [...best.values()]);
  }
  mixer.uncacheRoot(root);
  return out;
}

export class ModelActor {
  readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  private loop: THREE.AnimationAction | null = null;
  /** `hold`: khung đứng yên (chờ ném biên) — hết cảnh thì nhả. */
  private oneShot: { clip: ClipName; action: THREE.AnimationAction; hold?: true } | null = null;
  private readonly speeds: ClipSpeeds;
  /** Lấy đà ném biên: thân trên giữ bóng (`upperHold`), chân chạy clip thân dưới (`lowerActions`). */
  private upperHold: THREE.AnimationAction | null = null;
  /** Thủ môn ôm bóng: thân trên giữ khung cuối `gk_catch`, chân chạy/đứng theo vận tốc. */
  private upperCatch: THREE.AnimationAction | null = null;
  private readonly lowerActions = new Map<ClipName, THREE.AnimationAction>();
  private carrying = false;
  private readonly spine: THREE.Object3D | undefined;
  /** Xương chân [trái, phải] cho động tác đỡ bóng. */
  private readonly legs: readonly {
    upLeg?: THREE.Object3D;
    leg?: THREE.Object3D;
    foot?: THREE.Object3D;
  }[];
  /** Động tác đang làm: xoay người và bóng theo clip (F21). */
  private trick: Trick | null = null;
  private lastSkillTick = -1;
  private lastTouchTick = -1;
  private receiving: { foot: 'left' | 'right'; pose: ReceivePose; t: number } | null = null;
  private readonly hands: readonly [THREE.Object3D, THREE.Object3D] | null;
  /** Đếm số lần phát clip một lần: chọn bản thay thế và độ dao động tốc độ (tất định theo người). */
  private variant: number;
  /** Số giây liên tục sim báo đứng yên trong lúc clip lặp vẫn là clip di chuyển. */
  private slowSec = 0;
  /** Số giây clip lặp hiện tại đã phát. */
  private loopSec = 0;
  /** Tốc độ gần nhất lúc còn di chuyển, và số giây trôi qua từ đó (cho clip quay). */
  private recentSpeed = 0;
  private sinceMoving = Infinity;
  private turnCooldown = 0;
  private readonly team: TeamSide;
  private readonly isKeeper: boolean;
  private readonly playerId: string;
  /** Seed của thẻ (hoặc id nếu chưa có thẻ): chọn kiểu ăn mừng. */
  private seed = '';
  private readonly materials: ModelMaterials;
  private plate: THREE.Mesh | null = null;
  private readonly model: PlayerModel;
  private build = 0;

  constructor(model: PlayerModel, p: PlayerState, materials: ModelMaterials, avatarSeed?: string) {
    this.model = model;
    this.root = cloneSkinned(model.scene);
    this.team = p.team;
    this.isKeeper = p.position === 'GK';
    this.playerId = p.id;
    this.materials = materials;
    this.root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.castShadow = true;
      // Khung bao của skinned mesh không theo hoạt ảnh: tắt cắt khung để không biến mất khi ngã.
      o.frustumCulled = false;
    });
    this.setAvatarSeed(avatarSeed);
    this.attachNumber(playerNumber(p.id));
    this.speeds = model.speeds;
    this.variant = playerNumber(p.id);
    this.spine = this.root.getObjectByName('mixamorigSpine');
    this.legs = (['Left', 'Right'] as const).map((side) => ({
      upLeg: this.root.getObjectByName(`mixamorig${side}UpLeg`),
      leg: this.root.getObjectByName(`mixamorig${side}Leg`),
      foot: this.root.getObjectByName(`mixamorig${side}Foot`),
    }));
    const right = this.root.getObjectByName('mixamorigRightHand');
    const left = this.root.getObjectByName('mixamorigLeftHand');
    this.hands = right && left ? [right, left] : null;

    this.mixer = new THREE.AnimationMixer(this.root);
    for (const [name, clip] of model.clips) {
      this.actions.set(name as ClipName, this.mixer.clipAction(clip));
    }
    const throwIn = model.clips.get('throw_in');
    if (throwIn) this.upperHold = this.mixer.clipAction(maskClip(throwIn, false));
    const catchClip = model.clips.get('gk_catch');
    if (catchClip) this.upperCatch = this.mixer.clipAction(maskClip(catchClip, false));
    for (const name of CARRY_LOWER) {
      const clip = model.clips.get(name);
      if (clip) this.lowerActions.set(name, this.mixer.clipAction(maskClip(clip, true)));
    }
    this.mixer.addEventListener('finished', (e) => {
      if (this.oneShot?.action !== e.action) return;
      const next = ONE_SHOT[baseClip(this.oneShot.clip)]?.next;
      // clampWhenFinished giữ khung cuối với trọng số 1: không fade ra thì trộn mãi với clip lặp.
      e.action.fadeOut(FADE_SEC);
      this.oneShot = null;
      if (next) this.trigger(next);
    });
  }

  /** Giải phóng phần riêng của cầu thủ rời sân: số áo, skeleton, mixer (geometry/material dùng chung). */
  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    });
    const plate = this.plate;
    if (plate) {
      this.plate = null;
      const mat = plate.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }

  /** Cập nhật màu da/tóc, kiểu tóc/râu, dáng mặt và dáng người theo `avatar_seed` của thẻ (hoặc id). */
  setAvatarSeed(avatarSeed?: string): void {
    this.seed = avatarSeed ?? this.playerId;
    const material = this.materials.kit(
      kitColors(this.team, this.isKeeper, this.playerId, avatarSeed),
    );
    // Lưới Blender có 8 mesh tóc `hair_k` và 4 mesh râu `beard_k`: chỉ hiện kiểu của miniface thẻ.
    const { hairStyle, beard, faceWidth, jawRatio } = avatarSpec(this.seed);
    this.build = avatarBuild(this.seed);
    // Bề ngang mặt = co xương đầu (tóc/râu bám 100% xương này); hàm và thân là shape key.
    const head = this.root.getObjectByName('mixamorigHead');
    if (head) head.scale.x = faceWidth / AVATAR_FACE_WIDTHS[1];
    const morphs = { jaw: (jawRatio - 0.8) / 0.04, build_heavy: this.build };
    if (this.plate) this.plate.geometry = this.materials.plate(this.model.scene, this.build);
    this.root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      if (o.material !== material) o.material = material;
      for (const [name, value] of Object.entries(morphs)) {
        const i = o.morphTargetDictionary?.[name];
        if (i !== undefined) o.morphTargetInfluences![i] = value;
      }
      const extra = /^(hair|beard)_(\d)$/.exec(o.name);
      if (extra) o.visible = Number(extra[2]) === (extra[1] === 'hair' ? hairStyle : beard);
    });
  }

  /** Số áo sau lưng, gắn vào xương ngực, ôm theo lưng (`backPlateGeometry`). */
  private attachNumber(n: number): void {
    const spine = this.root.getObjectByName('mixamorigSpine2');
    if (!spine) return;
    const plate = new THREE.Mesh(
      this.materials.plate(this.model.scene, this.build),
      new THREE.MeshBasicMaterial({
        map: numberTexture(n, COLORS.shirtInk),
        transparent: true,
        depthWrite: false,
      }),
    );
    spine.add(plate);
    this.plate = plate;
  }

  /** Clip đang chủ đạo (một lần nếu có, không thì clip lặp) — cho công cụ soi chuyển động. */
  get clipName(): string {
    return this.oneShot?.clip ?? this.loop?.getClip().name ?? '';
  }

  /** Phát clip một lần (chuyền, sút, xoạc…), đè lên clip lặp đang chạy. */
  trigger(wanted: ClipName): void {
    this.variant += 1;
    const kinds = [wanted, ...(ALTERNATES[wanted] ?? []).filter((c) => this.actions.has(c))];
    const clip = kinds[this.variant % kinds.length]!;
    this.play(clip, 1 + SPEED_JITTER * Math.sin(this.variant * 2.4));
  }

  /** Ăn mừng bàn thắng theo kiểu của thẻ; model cũ chưa có clip ăn mừng thì thôi. */
  celebrate(): void {
    const clip = celebrateClipFor(this.seed, (c) => this.actions.has(c));
    if (clip) this.play(clip, 1);
  }

  private play(clip: ClipName, jitter: number): void {
    const base = ONE_SHOT[baseClip(clip)] ?? { start: 0, speed: 1 };
    const cfg = { ...base, speed: base.speed * jitter };
    // Model cũ chưa dựng lại (`pnpm assets`): thiếu bản chân trái thì dùng bản chân phải.
    const action =
      this.actions.get(cfg.source ?? clip) ?? this.actions.get(cfg.source ?? baseClip(clip));
    if (!action) {
      if (cfg.fallback) this.play(cfg.fallback, jitter);
      return;
    }
    if (this.oneShot?.action === action) {
      // Đang đứng ở khung giữ của chính clip này (chờ ném biên): chạy tiếp, không trộn với chính nó.
      action.paused = false;
      action.timeScale = cfg.speed;
      action.time = Math.min(cfg.start, action.getClip().duration * 0.9);
      this.oneShot = { clip, action };
      return;
    }
    this.startOnce(clip, action, cfg.start, cfg.speed);
  }

  private startOnce(
    clip: ClipName,
    action: THREE.AnimationAction,
    start: number,
    speed: number,
  ): void {
    this.oneShot?.action.fadeOut(FADE_SEC);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = speed;
    action.time = Math.min(start, action.getClip().duration * 0.9);
    action.fadeIn(FADE_SEC).play();
    this.loop?.fadeOut(FADE_SEC);
    this.loop = null;
    this.oneShot = { clip, action };
  }

  /**
   * Bắt đầu động tác đổi hướng `turn` rad (trái dương). `speed` null: kéo clip vừa khít `sec` giây. False nếu
   * model cũ thiếu clip.
   */
  private startTrick(
    name: TrickClip,
    side: 1 | -1,
    turn: number,
    start: number,
    speed: number,
  ): boolean {
    const clip = withFoot(name, side > 0 ? 'right' : 'left');
    const action = this.actions.get(clip);
    const track = this.model.tricks?.[name];
    if (!action || !track) return false;
    this.startOnce(clip, action, start, speed);
    this.trick = { clip, action, track, side, from: this.root.rotation.y, turn };
    return true;
  }

  /** Vào / bỏ động tác theo sim: Shift (`skill`), cắt bóng và Cruyff (`dribbleTouch`). */
  private updateTrick(p: PlayerState, state: MatchState, heading: number): void {
    const owns = state.ballOwnerId === p.id && state.phase === 'play' && !state.deadPause;
    const t = this.trick;
    if (t) {
      const done = this.oneShot?.action !== t.action;
      const late = t.action.time > t.action.getClip().duration * 0.6;
      const off = Math.abs(wrapAngle(heading - t.from - t.turn)) > TRICK_MAX_OFF;
      const tripped = !owns && t.clip.startsWith('skill') && !done && !late;
      if (done || !owns || (late && off)) {
        if (!done) {
          t.action.fadeOut(FADE_SEC);
          this.oneShot = null;
        }
        this.trick = null;
        // Hỏng giữa chừng: hụt chân một nhịp.
        if (tripped && state.phase === 'play' && !state.deadPause) this.play('stumble', 1);
      }
    }
    if (!owns) return;
    const yaw = this.root.rotation.y;
    const to = (dir: { x: number; y: number }) => wrapAngle(headingFromFacing(dir) - yaw);
    const skill = state.skill?.playerId === p.id ? state.skill : null;
    if (skill && skill.startTick !== this.lastSkillTick) {
      this.lastSkillTick = skill.startTick;
      const name = `skill_${skill.kind}` as const;
      const clip = this.actions.get(name);
      const track = this.model.tricks?.[name];
      if (!clip || !track) return;
      let turn = to(skill.dir);
      const mirrored = skill.kind === 'roulette' ? !!(skill.startTick & 1) : turn * track.angle < 0;
      const side = mirrored ? -1 : 1;
      if (skill.kind === 'roulette') turn += side * 2 * Math.PI;
      this.startTrick(name, side, turn, 0, clip.getClip().duration / (skill.ticks / TICK_RATE));
      return;
    }
    const touch = state.dribbleTouch?.playerId === p.id ? state.dribbleTouch : null;
    if (skill || !touch || touch.startTick === this.lastTouchTick) return;
    this.lastTouchTick = touch.startTick;
    const turn = to(touch.dir);
    if (Math.abs(turn) < TURN_MIN || this.recentSpeed < TURN_MIN_SPEED) return;
    const side = turn > 0 ? 1 : -1;
    if (touch.kind === 'push') this.startTrick('cut', side, turn, CUT_START, CUT_SPEED);
    else if (skillStars(p) >= CRUYFF_STARS)
      this.startTrick('cruyff', side, turn, CRUYFF_START, CRUYFF_SPEED);
  }

  /** Góc xoay thêm của người (rad) ở giây hiện tại của động tác, đã co theo góc cần đổi. */
  private trickPose(t: Trick): { frame: number; next: number; a: number; yaw: number } {
    const last = t.track.yaw.length - 1;
    const f = Math.min(last, t.action.time * t.track.fps);
    const frame = Math.floor(f);
    const next = Math.min(last, frame + 1);
    const a = f - frame;
    const deg = t.track.yaw[frame]! * (1 - a) + t.track.yaw[next]! * a;
    return { frame, next, a, yaw: THREE.MathUtils.degToRad(deg) * t.side };
  }

  /** Bóng của động tác đang làm, so với người (mặt sân x, y của sim; `z` = cao tâm bóng); null nếu không có. */
  trickBall(): { x: number; y: number; z: number } | null {
    const t = this.trick;
    if (!t) return null;
    const { frame, next, a, yaw } = this.trickPose(t);
    const at = (k: number) =>
      t.track.ball[frame * 3 + k]! * (1 - a) + t.track.ball[next * 3 + k]! * a;
    // Góc cần đổi khác góc của clip: xoay thêm dần theo đúng nhịp xoay người.
    const h = t.from + (this.root.rotation.y - t.from - yaw);
    const left = at(0) * t.side;
    const ahead = at(1);
    return {
      x: ahead * Math.sin(h) + left * Math.cos(h),
      y: ahead * Math.cos(h) - left * Math.sin(h),
      z: at(2),
    };
  }

  /** Đứng yên ở giây `time` của `clip` (tư thế giữ bóng) tới khi `trigger` chạy tiếp hoặc hết cảnh. */
  private holdPose(
    clip: ClipName,
    time: number,
    action: THREE.AnimationAction | undefined = this.actions.get(clip),
  ): void {
    if (!action || this.oneShot?.action === action) return;
    this.oneShot?.action.fadeOut(FADE_SEC);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.time = time;
    action.paused = true;
    action.fadeIn(FADE_SEC).play();
    this.loop?.fadeOut(FADE_SEC);
    this.loop = null;
    this.oneShot = { clip, action, hold: true };
  }

  /**
   * Điểm bóng nằm trong tay (toạ độ thế giới), gọi sau `update` của khung hình. Hai tay khép (bắt
   * bóng, ném biên) thì giữa hai tay; tay buông thì kẹp bên tay phải. False nếu model thiếu xương tay.
   */
  ballInHands(out: THREE.Vector3): boolean {
    if (!this.hands) return false;
    const [right, left] = this.hands;
    right.getWorldPosition(out);
    left.getWorldPosition(tmpHand);
    if (out.distanceTo(tmpHand) < TWO_HAND_GRIP) {
      out.add(tmpHand).multiplyScalar(0.5);
      return true;
    }
    // Đẩy bóng ra ngoài theo phương ngang từ trục người tới tay phải.
    this.root.getWorldPosition(tmpHand);
    tmpHand.set(out.x - tmpHand.x, 0, out.z - tmpHand.z);
    if (tmpHand.lengthSq() > 0) out.addScaledVector(tmpHand.normalize(), PALM_OFFSET);
    return true;
  }

  /** Chân đang ở nhịp chạy: clip gần như đứng (quay lúc đi bộ, đỡ bóng) chen vào sẽ bị cắt sau ~0,2 s, nhìn như nháy. */
  private get running(): boolean {
    const clip = this.loop?.getClip().name as ClipName | undefined;
    return !!clip && !IDLE_CLIPS.has(clip) && clip !== 'walk' && clip !== 'dribble_slow';
  }

  /** Đang trong động tác đỡ bóng (cho công cụ soi chuyển động). */
  get isReceiving(): boolean {
    return (
      this.receiving !== null || (!!this.oneShot && RECEIVE_CLIPS.has(baseClip(this.oneShot.clip)))
    );
  }

  /** Bắt đầu động tác đỡ bóng (sự kiện `receive` của sim); `z` = độ cao bóng lúc chạm. */
  receive(foot: 'left' | 'right', z: number): void {
    if (z > CHEST_MIN_Z && !this.oneShot && this.recentSpeed < RECEIVE_CLIP_MAX_SPEED) {
      if (this.startTrick('chest', foot === 'right' ? 1 : -1, 0, CHEST_START, CHEST_SPEED)) return;
    }
    const clip = receiveClipFor(z, foot, this.variant++);
    // Model có clip đỡ bóng: phát clip (không đè clip một lần khác đang chạy); không thì dựng tư thế bằng code.
    // Đang chạy nhanh: clip đỡ bóng là động tác đứng, phát cả clip thì người khựng mà vẫn trôi →
    // dùng tư thế dựng bằng code chồng lên dáng chạy.
    if (!this.running && this.actions.has(baseClip(clip))) {
      if (!this.oneShot) this.play(clip, 1);
      return;
    }
    this.receiving = { foot, pose: receivePose(z), t: 0 };
  }

  /** Lần chân vung tới trước kế tiếp của clip đi/chạy đang phát (nhịp dẫn bóng, `render/dribble.ts`). */
  nextContact(minSec: number, foot: Foot | null): FootContact | null {
    const action = this.loop;
    if (!action || this.oneShot) return null;
    const contacts = strideContacts(this.model).get(action.getClip().name);
    if (!contacts) return null;
    const period = action.getClip().duration / action.timeScale;
    let best: FootContact | null = null;
    for (const c of contacts) {
      if (foot && c.foot !== foot) continue;
      let sec = (c.time - action.time) / action.timeScale;
      while (sec < minSec) sec += period;
      if (!best || sec < best.sec) best = { foot: c.foot, sec, ahead: c.ahead, side: c.side };
    }
    return best;
  }

  /** Mỗi khung hình: xoay người, chọn clip lặp theo vận tốc, chạy mixer. `dt` = 0 khi tạm dừng. */
  update(dt: number, p: PlayerState, state: MatchState, heading: number): void {
    const turn = wrapAngle(heading - this.root.rotation.y);
    const turning = !!this.oneShot && TURN_CLIPS.has(this.oneShot.clip);
    if (dt > 0) this.updateTrick(p, state, heading);
    if (!this.trick)
      this.root.rotation.y += turn * Math.min(1, (turning ? TURN_RATE_CLIP : TURN_RATE) * dt);
    const speed = Math.hypot(p.vel.x, p.vel.y);
    if (speed >= TURN_MIN_SPEED) {
      this.recentSpeed = speed;
      this.sinceMoving = 0;
    } else this.sinceMoving += dt;
    // Đang quay thì chưa đếm nghỉ: thời gian nghỉ tính từ lúc clip quay kết thúc.
    this.turnCooldown = turning ? TURN_COOLDOWN_SEC : Math.max(0, this.turnCooldown - dt);

    const held = heldBall(state);
    const throwing = isThrowing(held, p);
    // Thủ môn ôm bóng (không đang lấy đà ném/phát, không đang chạy clip bắt/lao): giữ tư thế ôm.
    const keeping =
      held?.grip === 'keeper' &&
      held.playerId === p.id &&
      !!this.upperCatch &&
      state.windup?.playerId !== p.id &&
      (!this.oneShot || this.oneShot.hold === true);
    if (this.oneShot && this.shouldEnd(this.oneShot, p, state, throwing || keeping, turn)) {
      this.oneShot.action.fadeOut(FADE_SEC);
      this.oneShot = null;
    }
    // Lấy đà / đi tới điểm ném với bóng trên đầu: thân trên giữ tư thế, chân bước theo vận tốc.
    const carrying =
      keeping ||
      (throwing &&
        !!this.upperHold &&
        (!!state.restart?.throwRunUp || Math.hypot(p.vel.x, p.vel.y) > MOVING_SPEED));
    if (carrying !== this.carrying) {
      this.carrying = carrying;
      this.loop?.fadeOut(FADE_SEC);
      this.loop = null;
    }
    if (keeping) this.holdPose('gk_catch', KEEPER_HOLD_SEC, this.upperCatch!);
    else if (throwing) {
      if (carrying) this.holdPose('throw_in', THROW_IN_HOLD_SEC, this.upperHold!);
      else this.holdPose('throw_in', THROW_IN_HOLD_SEC);
    }
    if (!this.oneShot) {
      const dive = diveClip(p, state);
      if (dive) this.trigger(dive);
    }
    // Đổi hướng gấp lúc đang chạy/đi: người còn lệch hướng mới quá `TURN_MIN` → clip quay (sim đã đặt vị trí, chỉ là hiển thị).
    if (
      !this.oneShot &&
      !carrying &&
      dt > 0 &&
      this.turnCooldown === 0 &&
      this.sinceMoving < TURN_RECENT_SEC &&
      Math.abs(turn) >= TURN_MIN &&
      // Đang chạy thì clip quay chỉ kịp phát khi quay đầu; rẽ góc nhỏ hơn bị cắt ngay.
      !(this.running && (this.recentSpeed < WALK_MAX_SPEED || Math.abs(turn) < TURN_180_MIN))
    ) {
      const clip = turnClipFor(turn, this.recentSpeed, (c) => this.actions.has(c));
      if (clip) {
        this.play(clip, 1);
        this.turnCooldown = TURN_COOLDOWN_SEC;
      }
    }
    let lean = 0;
    // Clip một lần (bắt bóng, sút…) chen vào thì đếm lại thời gian đứng từ đầu.
    if (this.oneShot && !carrying) this.slowSec = 0;
    if (!this.oneShot || carrying) {
      const table = carrying ? this.lowerActions : this.actions;
      const current = this.loop?.getClip().name as ClipName | undefined;
      const dribbling = state.ballOwnerId === p.id && state.phase === 'play' && !keeping;
      const loco = locomotionFor(p, this.speeds, current, dribbling);
      const stance = !carrying && IDLE_CLIPS.has(loco.clip) ? idleClipFor(p, state, current) : null;
      if (stance && this.actions.has(stance)) loco.clip = stance;
      lean = carrying ? 0 : loco.lean;
      const stopping =
        IDLE_CLIPS.has(loco.clip) && current !== undefined && !IDLE_CLIPS.has(current);
      this.slowSec = stopping ? this.slowSec + dt : 0;
      this.loopSec += dt;
      // Đi ↔ jog ↔ chạy: tốc độ dao động quanh ngưỡng thì giữ clip hiện tại tới khi đã phát đủ lâu.
      const dwell =
        !!current &&
        current !== loco.clip &&
        STRIDE.has(current) &&
        STRIDE.has(loco.clip) &&
        this.loopSec < STRIDE_DWELL_SEC;
      // Dừng thoáng qua: giữ clip đang chạy (không đổi tốc độ phát) tới khi đứng đủ lâu.
      const action =
        (stopping && this.slowSec < IDLE_ENTER_SEC) || dwell ? this.loop : table.get(loco.clip);
      if (action && action !== this.loop) {
        action.reset().setLoop(THREE.LoopRepeat, Infinity);
        // Đi ↔ chạy ↔ chạy nhanh: giữ nhịp bước (cùng pha chu kỳ) để chân không giật khi trộn.
        if (this.loop && current && STRIDE.has(current) && STRIDE.has(loco.clip)) {
          const phase = this.loop.time / this.loop.getClip().duration;
          action.time = phase * action.getClip().duration;
        }
        action.fadeIn(FADE_SEC).play();
        this.loop?.fadeOut(FADE_SEC);
        this.loop = action;
        this.loopSec = 0;
      }
      if (action && action === table.get(loco.clip)) action.timeScale = loco.timeScale;
      else if (dwell && action) {
        const base = this.speeds[current!] ?? 2.5;
        action.timeScale = Math.min(2.2, Math.max(0.5, Math.hypot(p.vel.x, p.vel.y) / base));
      }
    }
    this.mixer.update(dt);
    const t = this.trick;
    if (t) {
      const base = THREE.MathUtils.degToRad(t.track.angle) * t.side;
      const { yaw } = this.trickPose(t);
      // Phần chênh giữa góc cần đổi và góc của clip rải theo tiến độ xoay.
      const progress = base === 0 ? t.action.time / t.action.getClip().duration : yaw / base;
      this.root.rotation.y = t.from + yaw + (t.turn - base) * progress;
    }
    // Mixer ghi đè xoay xương mỗi khung nên cộng thêm sau đó; +X cục bộ của Spine = cúi về trước.
    if (this.spine && lean > 0) this.spine.rotation.x += lean;
    this.applyReceive(dt);
  }

  /** Tư thế đỡ bóng cộng lên xương sau mixer; đang chạy clip một lần (sút, tắc…) thì bỏ. */
  private applyReceive(dt: number): void {
    const r = this.receiving;
    if (!r) return;
    r.t += dt;
    if (this.oneShot || r.t >= RECEIVE_TOTAL_SEC) {
      this.receiving = null;
      return;
    }
    const a = receiveAmp(r.t);
    const { pose } = r;
    const s = r.foot === 'left' ? 1 : -1;
    const b = this.legs[r.foot === 'left' ? 0 : 1]!;
    addRot(b.upLeg, AXIS_X, pose.upLeg[0] * a);
    addRot(b.upLeg, AXIS_Y, s * pose.upLeg[1] * a);
    addRot(b.upLeg, AXIS_Z, s * pose.upLeg[2] * a);
    addRot(b.leg, AXIS_X, pose.leg * a);
    addRot(b.foot, AXIS_Z, s * pose.footZ * a);
    addRot(this.spine, AXIS_X, pose.spine * a);
  }

  /** Clip một lần đã tới điểm dừng (`stop`), hoặc nằm sân mà sim đã cho chạy lại. */
  private shouldEnd(
    shot: { clip: ClipName; action: THREE.AnimationAction; hold?: true },
    p: PlayerState,
    state: MatchState,
    throwing: boolean,
    turn: number,
  ): boolean {
    if (shot.hold) return !throwing;
    // Ăn mừng chỉ trong quãng dừng sau bàn thắng: xếp giao bóng hoặc tua lại pha bóng thì nhả.
    if (shot.clip.startsWith('celebrate') && !state.deadPause) return true;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    // Clip quay / đỡ bóng là động tác gần như đứng: người đã chạy lại thì nhả ngay về clip chạy, không
    // thì chân đứng mà người vẫn trôi (F19).
    if (TURN_CLIPS.has(shot.clip) && speed > WALK_MAX_SPEED && Math.abs(turn) < TURN_DONE)
      return true;
    if (RECEIVE_CLIPS.has(baseClip(shot.clip)) && speed > WALK_MAX_SPEED) return true;
    const stop = ONE_SHOT[baseClip(shot.clip)]?.stop;
    if (stop !== undefined && shot.action.time >= stop) return true;
    return (
      GROUNDED.has(baseClip(shot.clip)) &&
      state.phase === 'play' &&
      state.tackleRecovery[p.id] === undefined &&
      speed > MOVING_SPEED
    );
  }
}
