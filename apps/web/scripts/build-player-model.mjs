/**
 * `pnpm assets` — dựng model cầu thủ cho trận 3D (task 5.18d, ADR-0009) từ file Mixamo gốc trong
 * `assets-src/mixamo/` (không commit: giấy phép Mixamo không cho phát tán file gốc, repo public).
 * Kết quả `apps/web/public/models/player.glb` cũng bị Git bỏ qua; thiếu file thì game dùng cầu thủ khối.
 *
 * Việc làm: nạp Y Bot + các clip đã chọn, ghim tại chỗ (sim tự di chuyển cầu thủ: bỏ dịch chuyển
 * ngang của hông, giữ độ cao để ngã/xoạc vẫn thấp người), đổi cm → m, xuất GLB.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  meshopt,
  prune,
  resample,
  simplifyPrimitive,
  weld,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = join(root, 'assets-src', 'mixamo');
const PACK = join(SRC, 'soccer-pack');
const OUT = join(root, 'apps', 'web', 'public', 'models', 'player.glb');
/** Lưới cầu thủ dựng bằng Blender (F8, `assets-src/player-mesh/build_*.py`); thiếu thì dùng lưới Y Bot. */
const MESH_SRC = join(root, 'assets-src', 'player-mesh', 'player-mesh.glb');
const CELEBRATIONS = join(root, 'assets-src', 'player-mesh', 'celebrations.json');
/** Động tác tự dựng 09–41 (`export_match_actions.py`). */
const MATCH_ACTIONS = join(root, 'assets-src', 'player-mesh', 'match-actions.json');
/**
 * Slot vật liệu trong Blender → số vùng tô màu (`REGION` ở `src/game/render/kit.ts`; 6 = mắt, màu cố
 * định ở `playerModel.ts`). Ghi vào thuộc tính `aRegion` (= vùng + 1; 0 = không có, web đoán theo độ
 * cao như lưới Y Bot) để web khỏi đoán vùng.
 */
const SLOT_REGION = {
  kit_shirt: 0,
  kit_shorts: 1,
  kit_socks: 2,
  kit_skin: 3,
  kit_hair: 4,
  kit_boots: 5,
  kit_eyes: 6,
};

/** Shape key của lưới Blender (`build_shapes.py`). */
const MORPHS = ['build_heavy', 'jaw'];

/** Tên clip trong game → file trong Soccer Game Pack. Đổi ở đây thì sửa cả `ClipName` ở web. */
const CLIPS = {
  idle: 'offensive idle',
  jog: 'jog forward',
  jog_back: 'jog backward',
  strafe_left: 'jog strafe left',
  strafe_right: 'jog strafe right',
  pass: 'kick soccerball',
  // Biến thể (web chọn xen kẽ): chuyền chân phải gốc, đánh đầu kiểu khác.
  pass_alt: 'kick soccerball (2)',
  header_alt: 'header soccerball (2)',
  shot: 'strike foward jog',
  penalty: 'soccer penalty kick',
  header: 'header soccerball',
  scissor: 'scissor kick',
  tackle: 'soccer tackle (2)',
  trip: 'soccer trip',
  fallen: 'fallen idle',
  get_up: 'standing up',
  throw_in: 'throw in',
  gk_idle: 'goalkeeper idle (2)',
  gk_sidestep: 'goalkeeper sidestep',
  // Bắt bóng theo độ cao lúc hai tay khép (đo trong clip): xúc 0,3 m, thấp 0,8 m, ngực 1,3 m, cao 2,3 m.
  gk_scoop: 'goalkeeper scoop',
  gk_catch_low: 'goalkeeper catch',
  gk_catch: 'goalkeeper catch (2)',
  gk_catch_high: 'goalkeeper catch (4)',
  // Đổ người cản bóng sệt (+X Mixamo là bên trái nhân vật: bản gốc sang trái).
  gk_block_left: 'goalkeeper body block',
  gk_block_right: 'goalkeeper body block (2)',
  // Đổ người kiểu khác (sang trái); bản phải lật gương (`MIRRORED`).
  gk_block_alt_left: 'goalkeeper body block (3)',
  // Băng ra bật nhảy bắt bóng bổng: hai tay khép ở 2,3 m lúc 1,49 s.
  gk_catch_leap: 'goalkeeper catch (3)',
  gk_miss: 'goalkeeper miss',
  // Mixamo quay mặt về +Z nên +X là bên trái nhân vật: bản gốc lao sang trái (dx +2,2 m), (2) sang phải.
  gk_dive_left: 'goalkeeper diving save',
  gk_dive_right: 'goalkeeper diving save (2)',
  gk_throw: 'goalkeeper overhand throw',
  gk_kick: 'goalkeeper drop kick',
};

/**
 * Clip đá bóng có hai bản: `<tên>` đá chân phải, `<tên>_l` chân trái — bản kia lật gương: đổi xương
 * Left↔Right, đảo dấu y/z của quaternion và x của vị trí (Y Bot đối xứng, đo lệch < 1 mm).
 * Giá trị = chân đá của file gốc (đo tốc độ bàn chân). Đổi danh sách thì sửa cả `FOOTED_CLIPS` ở
 * `src/game/render/animation.ts`.
 */
const FOOTED = {
  pass: 'left',
  shot: 'right',
  penalty: 'right',
  header: 'left',
  scissor: 'right',
  tackle: 'left',
  gk_kick: 'right',
  pass_alt: 'right',
  // Đỡ bóng bằng chân (bản gốc đo ở soccer-pack): chạm bóng ~1,1 s (receive), ~0,4 s (stall), ~0,5 s (knee_trap).
  receive: 'left',
  stall: 'right',
  stall_alt: 'right',
  knee_trap: 'left',
  knee_trap_alt: 'right',
};
/** Clip Blender (chân phải) cần thêm bản lật gương `_l`; khớp `FOOTED_CLIPS` ở web. */
const BLENDER_FOOTED = new Set([
  'cut',
  'cruyff',
  'skill_stepover',
  'skill_hook',
  'skill_roulette',
  'chest',
  'pass_short',
  'pass_long',
  'cross',
  'backheel',
  'shot_power',
  'shot_finesse',
  'volley',
  'bicycle',
  'poke',
  'tackle_slide',
]);

/**
 * Clip lật gương từ clip khác (không có bản đối xứng trong gói). Clip quay chỉ tải một bên
 * (Walking Left Turn, Running Right Turn) → bên kia lật gương.
 */
const MIRRORED = {
  gk_block_alt_right: 'gk_block_alt_left',
  walk_turn_right: 'walk_turn_left',
  run_turn_left: 'run_turn_right',
};

/**
 * Bay người vươn cao (đẩy bóng sát xà) — không có trong gói Mixamo: chế từ clip bay người, nâng
 * hông thêm tối đa `HIGH_DIVE_LIFT_CM` theo nửa sóng sin trong lúc bay (rời đất ~0,45 s, chạm đất
 * ~1,45 s, đo ở clip gốc) để tay lên ~1,7–1,9 m.
 */
const HIGH_DIVES = { gk_dive_high_left: 'gk_dive_left', gk_dive_high_right: 'gk_dive_right' };
const HIGH_DIVE_LIFT_CM = 80;
const HIGH_DIVE_AIR = [0.45, 1.45];
function liftClip(clip, name) {
  const [t0, t1] = HIGH_DIVE_AIR;
  const tracks = clip.tracks.map((tr) => {
    if (!tr.name.endsWith('Hips.position')) return tr;
    const v = Float32Array.from(tr.values);
    for (let i = 0; i < tr.times.length; i++) {
      const t = tr.times[i];
      if (t > t0 && t < t1)
        v[i * 3 + 1] += HIGH_DIVE_LIFT_CM * Math.sin((Math.PI * (t - t0)) / (t1 - t0));
    }
    return new tr.constructor(tr.name, tr.times, v);
  });
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

const swapSide = (n) => n.replace(/Left|Right/g, (s) => (s === 'Left' ? 'Right' : 'Left'));
function mirrorClip(clip, name) {
  const tracks = clip.tracks.map((t) => {
    const v = Float32Array.from(t.values);
    if (t.name.endsWith('.quaternion')) {
      for (let i = 0; i < v.length; i += 4) {
        v[i + 1] = -v[i + 1];
        v[i + 2] = -v[i + 2];
      }
    } else if (t.name.endsWith('.position')) {
      for (let i = 0; i < v.length; i += 3) v[i] = -v[i];
    }
    return new t.constructor(swapSide(t.name), t.times, v);
  });
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

/**
 * Clip thêm, không có trong Soccer Game Pack: tải riêng từ Mixamo (Y Bot, **bỏ** "In Place" để đo được
 * tốc độ bước) vào `assets-src/mixamo/` hoặc `assets-src/mixamo/extra/`, tên nào trong danh sách cũng
 * được (không phân biệt hoa thường). Thiếu file thì bỏ qua — game dùng `jog` thay thế.
 */
const OPTIONAL_CLIPS = {
  walk: ['walking', 'walk'],
  // Hai dáng chạy: web chọn tất định theo id cầu thủ (`runStyleFor`). `run` = dáng 1 (có thể đặt `fast run`).
  run: ['running-1', 'fast run', 'running', 'run'],
  run_alt: ['running-2'],
  walk_start: ['start walking'],
  walk_stop: ['stop walking'],
  walk_turn_left: ['walking left turn'],
  walk_turn_180: ['walking turn 180'],
  run_turn_right: ['running right turn'],
  run_turn_180: ['running turn 180'],
  // Trong soccer-pack, web chưa dùng từ trước. Chéo: (1) = tiến/lùi sang PHẢI nhân vật, (2) = sang TRÁI (đo hướng hông).
  jog_diag_fwd_right: ['jog forward diagonal'],
  jog_diag_fwd_left: ['jog forward diagonal (2)'],
  jog_diag_back_right: ['jog backward diagonal'],
  jog_diag_back_left: ['jog backward diagonal (2)'],
  receive: ['receive soccerball'],
  stall: ['stall soccerball (4)'],
  stall_alt: ['stall soccerball (2)'],
  knee_trap: ['kneeing soccerball'],
  knee_trap_alt: ['kneeing soccerball (2)'],
  celebrate_rally: ['rallying'],
};

/**
 * Clip quay: Mixamo xoay hông quanh trục dọc (đến 180°) nhưng web đã tự xoay cả người về hướng chạy
 * mới → bỏ phần xoay dọc của hông (giữ cúi/nghiêng và chân bước) kẻo quay hai lần rồi giật về.
 */
const TURN_CLIPS = new Set(['walk_turn_left', 'walk_turn_180', 'run_turn_right', 'run_turn_180']);
function stripHipsYaw(clip) {
  const hips = clip.tracks.find((t) => t.name.endsWith('Hips.quaternion'));
  if (!hips) return;
  const v = hips.values;
  const q = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  for (let i = 0; i < v.length; i += 4) {
    q.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
    twist.set(0, v[i + 1], 0, v[i + 3]).normalize();
    q.premultiply(twist.invert());
    v[i] = q.x;
    v[i + 1] = q.y;
    v[i + 2] = q.z;
    v[i + 3] = q.w;
  }
}

/** File `<tên>.fbx` đầu tiên khớp (không phân biệt hoa thường) trong các thư mục clip thêm. */
function findOptional(names) {
  for (const dir of [SRC, join(SRC, 'extra'), PACK]) {
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir);
    for (const name of names) {
      const hit = files.find((f) => f.toLowerCase() === `${name}.fbx`);
      if (hit) return join(dir, hit);
    }
  }
  return null;
}
/** Clip chạy/đi: đo tốc độ bước (m/s) từ dịch chuyển hông trước khi ghim, để web phát khớp chân. */
const LOCOMOTION = new Set([
  'jog',
  'jog_back',
  'strafe_left',
  'strafe_right',
  'walk',
  'run',
  'run_alt',
  'jog_diag_fwd_left',
  'jog_diag_fwd_right',
  'jog_diag_back_left',
  'jog_diag_back_right',
]);

/** Node không có FileReader; GLTFExporter (binary) chỉ cần readAsArrayBuffer + onloadend. */
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      this.onloadend?.();
    });
  }
};

const loader = new FBXLoader();
function loadFbx(path) {
  const buf = readFileSync(path);
  return loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

/** Ngón tay gần như không thấy từ camera truyền hình: bỏ track để file nhẹ (bàn tay khép hờ, `fingerCurl`). */
const FINGER = /(Thumb|Index|Middle|Ring|Pinky)\d/;

/** Tốc độ ngang (m/s) của hông trong clip — Mixamo dùng cm. */
function strideSpeed(clip) {
  const hips = clip.tracks.find((t) => t.name.endsWith('Hips.position'));
  if (!hips || clip.duration === 0) return 0;
  const v = hips.values;
  const n = v.length - 3;
  return Math.hypot(v[n] - v[0], v[n + 2] - v[2]) / 100 / clip.duration;
}

/** Ghim hông tại chỗ: x/z giữ như khung đầu, y (độ cao) giữ nguyên. */
function pinInPlace(clip) {
  const hips = clip.tracks.find((t) => t.name.endsWith('Hips.position'));
  if (!hips) return;
  const v = hips.values;
  for (let i = 0; i < v.length; i += 3) {
    v[i] = v[0];
    v[i + 2] = v[2];
  }
}

const characterPath = join(SRC, 'ybot.fbx');
if (!existsSync(characterPath)) {
  console.error(`Thiếu ${characterPath} — tải Y Bot từ Mixamo (xem docs/plans 5.18d).`);
  process.exit(1);
}
const character = loadFbx(characterPath);
character.animations = [];
// FBXLoader để lại thông tin biến đổi gốc trong userData → GLTFExporter ghi thành extras (~50 KB thừa).
// Gộp đỉnh trùng theo vị trí + trọng số xương (bỏ uv/normal tách cạnh của Mixamo) rồi tính lại normal mượt.
character.traverse((o) => {
  o.userData = {};
  if (o.isMesh) {
    o.geometry.deleteAttribute('uv');
    o.geometry.deleteAttribute('normal');
    o.geometry = mergeVertices(o.geometry, 1e-4);
    o.geometry.computeVertexNormals();
  }
});

/**
 * Thay lưới Y Bot bằng lưới Blender, gắn vào **khung xương FBX** (khớp sẵn với mọi clip Mixamo) theo
 * tên xương. Khung xương trong glb của Blender có trục xương khác FBX nên không dùng thẳng được; ở tư
 * thế nghỉ hai khung trùng nhau, nên đặt đỉnh theo toạ độ thế giới lúc nghỉ rồi bind lại là đủ.
 * Thân (nhiều slot) gộp về một geometry (1 draw call); tóc `hair_k` / râu `beard_k` giữ thành mesh
 * riêng để web bật theo miniface.
 */
async function useBlenderMesh(character) {
  const buf = readFileSync(MESH_SRC);
  const gltf = await new GLTFLoader().parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  gltf.scene.updateMatrixWorld(true);
  character.updateMatrixWorld(true);
  const old = [];
  character.traverse((o) => o.isSkinnedMesh && old.push(o));
  // Mọi xương trong cây FBX (skeleton của Alpha_Surface bỏ các xương mút như Toe_End, glb thì có).
  const bones = [];
  character.traverse((o) => o.isBone && bones.push(o));
  const boneIndex = new Map(bones.map((b, i) => [b.name, i]));
  // Toạ độ thế giới glb (m) → toạ độ trong `character` (cm, FBX).
  const toCharacter = new THREE.Matrix4()
    .copy(character.matrixWorld)
    .invert()
    .multiply(new THREE.Matrix4().makeScale(100, 100, 100));
  /** Geometry của một primitive glb đã đưa về toạ độ `character`, chỉ số xương theo FBX, kèm `aRegion`. */
  function convert(mesh) {
    const g = new THREE.BufferGeometry();
    const src = mesh.geometry;
    g.setAttribute('position', src.getAttribute('position').clone());
    g.setAttribute('normal', src.getAttribute('normal').clone());
    g.setIndex(src.getIndex().clone());
    const matrix = new THREE.Matrix4().multiplyMatrices(toCharacter, mesh.bindMatrix);
    g.applyMatrix4(matrix);
    // Shape key là độ dời: chỉ xoay + co, không tịnh tiến. MỌI mesh mang đủ `MORPHS` (thiếu thì toàn 0):
    // cùng material mà khác số shape key thì three tra lại shader ở từng draw call (đo: tụt ~19% FPS).
    const linear = new THREE.Matrix3().setFromMatrix4(matrix);
    g.morphTargetsRelative = true;
    g.morphAttributes.position = MORPHS.map((name) => {
      const k = mesh.morphTargetDictionary?.[name];
      return k === undefined
        ? new THREE.Float32BufferAttribute(g.getAttribute('position').count * 3, 3)
        : src.morphAttributes.position[k].clone().applyMatrix3(linear);
    });
    const joints = src.getAttribute('skinIndex');
    const remap = mesh.skeleton.bones.map((b) => {
      const i = boneIndex.get(b.name);
      if (i === undefined)
        throw new Error(`Xương "${b.name}" của ${MESH_SRC} không có trong Y Bot`);
      return i;
    });
    const idx = new Uint16Array(joints.count * 4);
    for (let i = 0; i < joints.count; i++)
      for (let k = 0; k < 4; k++) idx[i * 4 + k] = remap[joints.getComponent(i, k)];
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', src.getAttribute('skinWeight').clone());
    const region = SLOT_REGION[mesh.material.name];
    if (region === undefined) throw new Error(`Slot vật liệu lạ "${mesh.material.name}"`);
    g.setAttribute(
      'aRegion',
      new THREE.Float32BufferAttribute(
        new Float32Array(g.getAttribute('position').count).fill(region + 1),
        1,
      ),
    );
    return g;
  }
  const skeleton = new THREE.Skeleton(bones); // inverse tính từ tư thế nghỉ hiện tại của FBX
  for (const o of old) o.removeFromParent();
  const material = new THREE.MeshStandardMaterial({ name: 'kit' });
  const add = (name, geometry) => {
    const m = new THREE.SkinnedMesh(geometry, material);
    m.name = name;
    // Tên shape key → `extras.targetNames` của GLB (mergeGeometries làm mất tên trên attribute).
    m.morphTargetDictionary = Object.fromEntries(MORPHS.map((n, i) => [n, i]));
    // Con trực tiếp của `character`: geometry ở toạ độ `character` nên bindMatrix = matrixWorld của nó.
    character.add(m);
    m.updateMatrixWorld(true);
    m.bind(skeleton, new THREE.Matrix4().copy(character.matrixWorld));
    return m;
  };
  const body = [];
  gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (/^(hair|beard)_\d$/.test(o.name)) add(o.name, convert(o));
    else body.push(convert(o));
  });
  const merged = mergeGeometries(body);
  merged.morphTargetsRelative = true; // mergeGeometries làm mất cờ này → độ dời bị hiểu là vị trí
  add('body', merged);
}

const clips = [];
/** Tốc độ bước của clip di chuyển, ghi vào `extras` của GLB (web đọc ở `playerModel.ts`). */
const clipSpeeds = {};
/** Động tác có xoay người và bóng đi theo clip: đường xoay + đường bóng (cũng nằm trong `extras`). */
const tricks = {};
function addClip(name, path) {
  const clip = loadFbx(path).animations[0];
  clip.name = name;
  // Ăn mừng quay gần: giữ ngón tay của clip gốc.
  if (!name.startsWith('celebrate')) clip.tracks = clip.tracks.filter((t) => !FINGER.test(t.name));
  if (LOCOMOTION.has(name)) {
    const speed = strideSpeed(clip);
    if (speed > 0.3) clipSpeeds[name] = Number(speed.toFixed(2));
  }
  pinInPlace(clip);
  if (TURN_CLIPS.has(name)) stripHipsYaw(clip);
  if (!FOOTED[name]) {
    clips.push(clip);
    return;
  }
  const mirrored = mirrorClip(clip, '');
  const [right, left] = FOOTED[name] === 'right' ? [clip, mirrored] : [mirrored, clip];
  right.name = name;
  left.name = `${name}_l`;
  clips.push(right, left);
}
for (const [name, file] of Object.entries(CLIPS)) {
  const path = join(PACK, `${file}.fbx`);
  if (!existsSync(path)) {
    console.error(`Thiếu ${path}`);
    process.exit(1);
  }
  addClip(name, path);
}
const byName = (n) => clips.find((c) => c.name === n);
for (const [name, from] of Object.entries(HIGH_DIVES)) clips.push(liftClip(byName(from), name));
for (const [name, files] of Object.entries(OPTIONAL_CLIPS)) {
  const path = findOptional(files);
  if (path) addClip(name, path);
  else console.warn(`Bỏ qua clip "${name}": chưa có ${files.map((f) => `${f}.fbx`).join(' / ')}`);
}
for (const [name, from] of Object.entries(MIRRORED)) {
  const src = byName(from);
  if (src) clips.push(mirrorClip(src, name));
  else console.warn(`Bỏ qua clip "${name}": thiếu clip gốc "${from}"`);
}

/**
 * Gập ngón tay: góc (độ) của ba đốt khi nắm đấm. Clip Mixamo bỏ track ngón (`FINGER`) nên bàn tay sẽ
 * xoè như chữ T ở mọi động tác; đặt tư thế gốc của ngón là hơi khép (`RELAXED`), clip nào cần thì ghi đè.
 */
const FIST = { Index: [75, 95, 60], Middle: [80, 95, 60], Ring: [82, 95, 60], Pinky: [85, 95, 60] };
const FIST_THUMB = [25, 40, 50];
/** Bàn tay thả lỏng: cong dần từ trỏ tới út (cùng số với `CASCADE` của build_match_actions.py). */
const RELAXED = {
  Index: [15, 20, 12],
  Middle: [24, 30, 18],
  Ring: [34, 40, 24],
  Pinky: [44, 48, 30],
  Thumb: [20, 15, 10],
};
/** Góc cục bộ của đốt ngón khi nắm `amount` (0–1), hoặc khi thả lỏng (không truyền `amount`). Khung xương phải đang ở tư thế nghỉ (chữ T, lòng tay úp). */
function fingerCurl(bone, amount) {
  const [, side, finger, joint] = /(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(
    bone.name,
  );
  const s = side === 'Left' ? 1 : -1;
  const thumb = finger === 'Thumb';
  // Ngón dài gập quanh trục trước-sau xuống lòng tay; ngón cái khép ngang trước các ngón.
  const axis = thumb ? new THREE.Vector3(0.35, s, 0).normalize() : new THREE.Vector3(0, 0, -s);
  const deg =
    amount === undefined
      ? RELAXED[finger][joint - 1]
      : (thumb ? FIST_THUMB : FIST[finger])[joint - 1] * amount;
  const q = new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
  const parentRest = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  return parentRest.multiply(q).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
}
const fingers = [];
character.traverse(
  (o) => o.isBone && /Hand(Thumb|Index|Middle|Ring|Pinky)[123]$/.test(o.name) && fingers.push(o),
);

/**
 * Clip dựng trong Blender (ăn mừng F17, động tác trận đấu F20/F21): file ghi góc xoay **thế giới** của
 * từng xương so với tư thế nghỉ → đổi sang góc cục bộ của khung xương FBX (đang ở tư thế nghỉ).
 */
function addBlenderClips(path) {
  character.updateMatrixWorld(true);
  const world = (o) => o.getWorldQuaternion(new THREE.Quaternion());
  const delta = new THREE.Quaternion();
  const local = new THREE.Quaternion();
  for (const [
    name,
    { fps, frames, hips, bones, fingers: tips, curl, speed, yaw, ball, angle },
  ] of Object.entries(JSON.parse(readFileSync(path, 'utf8')))) {
    const times = Array.from({ length: frames }, (_, i) => i / fps);
    const tracks = Object.entries(bones).map(([bone, d]) => {
      const node = character.getObjectByName(`mixamorig${bone}`);
      const parent = bones[node.parent.name.replace('mixamorig', '')];
      const rest = world(node);
      const parentRest = world(node.parent).invert();
      const v = [];
      for (let i = 0; i < d.length; i += 4) {
        // cục bộ = nghỉ(cha)⁻¹ · Δ(cha)⁻¹ · Δ · nghỉ
        local.copy(parentRest);
        if (parent) local.multiply(delta.fromArray(parent, i).invert());
        local.multiply(delta.fromArray(d, i)).multiply(rest).toArray(v, i);
      }
      return new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, times, v);
    });
    // Ngón tay dựng sẵn (ghi thưa): góc xoay so với đốt trước, trục thế giới ở tư thế nghỉ.
    for (const [bone, d] of Object.entries(tips?.bones ?? {})) {
      const node = character.getObjectByName(`mixamorig${bone}`);
      const parentRest = world(node.parent).invert();
      const rest = world(node);
      const v = [];
      for (let i = 0; i < d.length; i += 4)
        local.copy(parentRest).multiply(delta.fromArray(d, i)).multiply(rest).toArray(v, i);
      const at = tips.times.map((f) => f / fps);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, at, v));
    }
    for (const f of curl ? fingers : []) {
      const c = curl[f.name.includes('Left') ? 'Left' : 'Right'];
      const v = times.flatMap((_, i) =>
        fingerCurl(f, c[i * 2 + Number(f.name.includes('Index'))]).toArray(),
      );
      tracks.push(new THREE.QuaternionKeyframeTrack(`${f.name}.quaternion`, times, v));
    }
    const root = character.getObjectByName('mixamorigHips');
    const pos = hips.map((m, i) => root.position.getComponent(i % 3) + m * 100);
    tracks.push(new THREE.VectorKeyframeTrack(`${root.name}.position`, times, pos));
    const clip = new THREE.AnimationClip(name, times.at(-1), tracks);
    clips.push(clip);
    if (speed) clipSpeeds[name] = speed;
    // Có xoay người: web tự xoay model theo `yaw` và đặt bóng theo `ball`.
    if (yaw) tricks[name] = { fps, angle, yaw, ball };
    if (name.endsWith('_left') || name.endsWith('_right')) {
      const other = name.endsWith('_left') ? 'right' : 'left';
      clips.push(mirrorClip(clip, name.replace(/(left|right)$/, other)));
    } else if (BLENDER_FOOTED.has(name)) clips.push(mirrorClip(clip, `${name}_l`));
  }
}
for (const path of [CELEBRATIONS, MATCH_ACTIONS]) {
  if (existsSync(path)) addBlenderClips(path);
  else console.warn(`Không có ${path}: bỏ các động tác dựng bằng Blender trong đó.`);
}

if (existsSync(MESH_SRC)) await useBlenderMesh(character);
else console.warn(`Không có ${MESH_SRC}: dùng lưới Y Bot.`);

// Sau khi bind lưới: khép hờ bàn tay cho mọi clip không có track ngón.
character.updateMatrixWorld(true);
const relaxed = fingers.map((f) => fingerCurl(f));
fingers.forEach((f, i) => f.quaternion.copy(relaxed[i]));

// Mixamo dùng cm; bọc ngoài một nhóm thu nhỏ 0,01 để model cao ~1,8 m.
const scene = new THREE.Group();
scene.name = 'Player';
scene.userData = { clipSpeeds, tricks };
character.scale.setScalar(0.01);
scene.add(character);
scene.updateMatrixWorld(true);

const glb = await new GLTFExporter().parseAsync(scene, {
  binary: true,
  animations: clips,
  onlyVisible: false,
});
/** Tính lại vertex normal mượt (trung bình có trọng số diện tích) sau khi simplify. */
function recomputeSmoothNormals(doc) {
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const norm = prim.getAttribute('NORMAL');
      if (!pos || !idx || !norm) continue;
      const accum = new Float32Array(pos.getCount() * 3);
      const triCount = idx.getCount() / 3;
      for (let t = 0; t < triCount; t++) {
        const i0 = idx.getScalar(t * 3);
        const i1 = idx.getScalar(t * 3 + 1);
        const i2 = idx.getScalar(t * 3 + 2);
        const a = pos.getElement(i0, []);
        const b = pos.getElement(i1, []);
        const c = pos.getElement(i2, []);
        pA.set(a[0], a[1], a[2]);
        pB.set(b[0], b[1], b[2]);
        pC.set(c[0], c[1], c[2]);
        cb.subVectors(pC, pB);
        ab.subVectors(pA, pB);
        cb.cross(ab);
        for (const vi of [i0, i1, i2]) {
          accum[vi * 3] += cb.x;
          accum[vi * 3 + 1] += cb.y;
          accum[vi * 3 + 2] += cb.z;
        }
      }
      for (let i = 0; i < pos.getCount(); i++) {
        const x = accum[i * 3];
        const y = accum[i * 3 + 1];
        const z = accum[i * 3 + 2];
        const len = Math.hypot(x, y, z) || 1;
        norm.setElement(i, [x / len, y / len, z / len]);
      }
    }
  }
}

// Nén: bỏ khung hình thừa, gộp đỉnh trùng, giữ chi tiết thân/đầu (0,92) và giảm mạnh khớp nhỏ (0,25)
// để tổng tam giác vẫn < 2× cũ, tính lại normal mượt, nén meshopt.
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.readBinary(new Uint8Array(glb));
await doc.transform(resample({ tolerance: 1e-4 }), weld());
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const matName = prim.getMaterial()?.getName() ?? '';
    // Lưới Blender đã đúng ngân sách tam giác: không giảm thêm (giảm sẽ phá viền tóc / vùng áo).
    if (matName === 'kit') continue;
    const ratio = matName.includes('Joints') ? 0.25 : 0.92;
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.002 });
  }
}
recomputeSmoothNormals(doc);
await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
let totalTris = 0;
let totalVerts = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const verts = prim.getAttribute('POSITION')?.getCount() ?? 0;
    const tris = (prim.getIndices()?.getCount() ?? verts) / 3;
    totalVerts += verts;
    totalTris += tris;
  }
}
const out = await io.writeBinary(doc);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out);
console.log('Tốc độ bước (m/s):', clipSpeeds);
console.log(
  `Đã ghi ${OUT} (${(out.byteLength / 1e6).toFixed(2)} MB, ${clips.length} clip, ${totalTris} tris, ${totalVerts} verts)`,
);
