import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cpuEasyTeam, createMatch, starterLikeTeam, type MatchState } from '@pitch/sim';
import { avatarBuild, avatarSpec } from '@pitch/shared';
import {
  ModelActor,
  ModelMaterials,
  backPlateGeometry,
  idleClipFor,
  RECEIVE_HOLD_SEC,
  RECEIVE_THIGH_Z,
  RECEIVE_TOTAL_SEC,
  RECEIVE_UP_SEC,
  maskClip,
  receiveAmp,
  receiveClipFor,
  receivePose,
  type PlayerModel,
} from './playerModel';

/** Model tối giản: một xương hông, mỗi clip đặt hông ở một độ cao riêng. */
function fakeModel(): PlayerModel {
  const scene = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'mixamorigHips';
  scene.add(hips);
  const clip = (name: string, y: number, duration: number) =>
    new THREE.AnimationClip(name, duration, [
      new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, duration], [0, y, 0, 0, y, 0]),
    ]);
  const clips = [clip('idle', 1, 1), clip('jog', 1, 1), clip('pass', 0.2, 0.5)];
  return { scene, clips: new Map(clips.map((c) => [c.name, c])), speeds: {} };
}

describe('ModelActor', () => {
  it('clip một lần phát xong thì nhả hẳn về clip lặp, không kẹt khung cuối (đứng nghiêng)', () => {
    const state: MatchState = {
      ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 }),
      phase: 'play',
    };
    const p = state.players[2]!;
    const actor = new ModelActor(fakeModel(), p, new ModelMaterials());
    const hips = actor.root.getObjectByName('mixamorigHips')!;
    actor.update(0.5, p, state, 0);
    actor.trigger('pass');
    for (let i = 0; i < 120; i++) actor.update(1 / 60, p, state, 0);
    expect(hips.position.y).toBeCloseTo(1, 3);
  });

  it('đang chạy mà tốc độ tụt về 0 thoáng qua (quay đầu) thì giữ clip chạy; đứng hẳn mới về idle (C5 G1)', () => {
    const state: MatchState = {
      ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 }),
      phase: 'play',
    };
    const base = state.players[2]!;
    const run = { ...base, vel: { x: 3, y: 0 }, facing: { x: 1, y: 0 } };
    const stop = { ...run, vel: { x: 0, y: 0 } };
    const actor = new ModelActor(fakeModel(), run, new ModelMaterials());
    for (let i = 0; i < 30; i++) actor.update(1 / 60, run, state, 0);
    expect(actor.clipName).toBe('jog');
    for (let i = 0; i < 9; i++) actor.update(1 / 60, stop, state, 0); // 150 ms
    expect(actor.clipName).toBe('jog');
    for (let i = 0; i < 30; i++) actor.update(1 / 60, stop, state, 0);
    expect(actor.clipName).toBe('idle');
  });
});

describe('ModelActor — ăn mừng (F17)', () => {
  const state: MatchState = {
    ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 }),
    phase: 'play',
  };
  const p = state.players[2]!;
  const paused = { ...state, deadPause: { endTick: 999 } } as unknown as MatchState;

  it('phát trong quãng dừng, hết quãng dừng (hoặc tua lại trước bàn thắng) thì nhả về clip lặp', () => {
    const model = fakeModel();
    const clips = new Map(model.clips).set(
      'celebrate_sky',
      new THREE.AnimationClip('celebrate_sky', 5, [
        new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 5], [0, 2, 0, 0, 2, 0]),
      ]),
    );
    const actor = new ModelActor({ ...model, clips }, p, new ModelMaterials(), 'seed-a');
    actor.celebrate();
    for (let i = 0; i < 30; i++) actor.update(1 / 60, p, paused, 0);
    expect(actor.clipName).toBe('celebrate_sky');
    for (let i = 0; i < 30; i++) actor.update(1 / 60, p, state, 0);
    expect(actor.clipName).toBe('idle');
  });

  it('model cũ không có clip ăn mừng thì giữ clip lặp', () => {
    const actor = new ModelActor(fakeModel(), p, new ModelMaterials());
    actor.update(1 / 60, p, paused, 0);
    actor.celebrate();
    expect(actor.clipName).toBe('idle');
  });
});

describe('ModelActor — không nháy lúc xuất phát (giao bóng)', () => {
  const s = createMatch({
    home: starterLikeTeam,
    away: cpuEasyTeam,
    difficulty: 'easy',
    seed: 1,
  });
  const state: MatchState = { ...s, phase: 'play', ballOwnerId: null };
  const base = s.players[2]!;
  const model = fakeModel();
  const clips = new Map(model.clips);
  for (const n of ['walk', 'walk_turn_left', 'receive', 'stall', 'stall_alt'])
    clips.set(n, new THREE.AnimationClip(n, 1, model.clips.get('jog')!.tracks));
  const at = (speed: number) => ({ ...base, vel: { x: 0, y: speed }, facing: { x: 0, y: 1 } });
  const actorAt = (speed: number) => {
    const actor = new ModelActor(
      { ...model, clips, speeds: { walk: 1.4, jog: 3 } },
      at(speed),
      new ModelMaterials(),
    );
    actor.root.rotation.y = 0;
    for (let i = 0; i < 40; i++) actor.update(1 / 60, at(speed), state, 0);
    return actor;
  };

  it('chân đang nhịp chạy: đổi hướng ở tốc độ thấp chỉ xoay người, đi bộ thật mới phát clip quay', () => {
    const jogging = actorAt(3);
    jogging.update(1 / 60, at(1.5), state, 2);
    expect(jogging.clipName).not.toBe('walk_turn_left');
    const walking = actorAt(1.5);
    walking.update(1 / 60, at(1.5), state, 2);
    expect(walking.clipName).toBe('walk_turn_left');
  });

  it('chân đang nhịp chạy: đỡ bóng bằng tư thế chồng lên dáng chạy, không chen clip đứng', () => {
    const jogging = actorAt(2.4);
    jogging.receive('right', 0);
    expect(jogging.clipName).toBe('jog');
    expect(jogging.isReceiving).toBe(true);
  });
});

describe('idleClipFor', () => {
  it('thủ môn vào dáng sẵn sàng khi bóng gần, giữ dáng trong vùng đệm quanh ngưỡng', () => {
    const s = createMatch({
      home: starterLikeTeam,
      away: cpuEasyTeam,
      difficulty: 'easy',
      seed: 1,
    });
    const gk = s.players.find((p) => p.position === 'GK')!;
    const at = (m: number): MatchState => ({
      ...s,
      phase: 'play',
      ballOwnerId: null,
      ball: { ...s.ball, pos: { x: gk.pos.x + m, y: gk.pos.y } },
    });
    expect(idleClipFor(gk, at(20))).toBe('gk_set');
    expect(idleClipFor(gk, at(30))).toBeNull();
    expect(idleClipFor(gk, at(30), 'gk_set')).toBe('gk_set');
    expect(idleClipFor(gk, at(40), 'gk_set')).toBeNull();
  });
});

describe('ModelActor — động tác kỹ thuật (F21)', () => {
  const match = createMatch({
    home: starterLikeTeam,
    away: cpuEasyTeam,
    difficulty: 'easy',
    seed: 1,
  });
  const base = match.players[2]!;
  const p = { ...base, vel: { x: 0, y: 4 }, facing: { x: 0, y: 1 }, skillMoves: 5 };
  const model = fakeModel();
  // Clip 1 s, xoay đều 90° sang trái, bóng luôn 0,5 m trước hướng vào.
  const track = {
    fps: 2,
    angle: 90,
    yaw: [0, 45, 90],
    ball: [0, 0.5, 0.11, 0, 0.5, 0.11, 0, 0.5, 0.11],
  };
  const names = ['skill_hook', 'skill_hook_l', 'trip'];
  const clips = new Map(model.clips);
  for (const n of names)
    clips.set(n, new THREE.AnimationClip(n, 1, model.clips.get('jog')!.tracks));
  const withTricks = { ...model, clips, tricks: { skill_hook: track } };
  const skill = {
    playerId: p.id,
    kind: 'hook' as const,
    startTick: 100,
    ticks: 30,
    from: { x: 0, y: 1 },
    dir: { x: 1, y: 0 },
    fail: false,
  };
  const doing: MatchState = { ...match, phase: 'play', ballOwnerId: p.id, tick: 100, skill };
  const start = () => {
    const actor = new ModelActor(withTricks, p, new ModelMaterials());
    actor.root.rotation.y = 0;
    actor.update(1 / 60, p, doing, 0);
    return actor;
  };

  it('xoay người theo clip, khớp số tick của sim, xong thì về hướng ra và trả bóng', () => {
    const actor = start();
    expect(actor.trickBall()).not.toBeNull();
    for (let i = 0; i < 15; i++) actor.update(1 / 60, p, doing, Math.PI / 2);
    expect(actor.root.rotation.y).toBeGreaterThan(Math.PI / 5);
    expect(actor.root.rotation.y).toBeLessThan((Math.PI * 3) / 10);
    for (let i = 0; i < 25; i++) actor.update(1 / 60, p, doing, Math.PI / 2);
    expect(actor.trickBall()).toBeNull();
    expect(actor.root.rotation.y).toBeCloseTo(Math.PI / 2, 1);
  });

  it('mất bóng giữa chừng thì bỏ động tác, vấp một nhịp', () => {
    const actor = start();
    for (let i = 0; i < 10; i++) actor.update(1 / 60, p, doing, 0);
    actor.update(1 / 60, p, { ...doing, ballOwnerId: null, skill: null }, 0);
    expect(actor.trickBall()).toBeNull();
    expect(actor.clipName).toBe('stumble');
  });

  it('model cũ không có đường xoay thì giữ clip chạy', () => {
    const actor = new ModelActor(model, p, new ModelMaterials());
    actor.update(1 / 60, p, doing, 0);
    expect(actor.trickBall()).toBeNull();
  });
});

describe('ModelActor — bóng trong tay', () => {
  /** Model có xương hông + hai tay; clip `throw_in` dài 2 s, hông đi từ 0 lên 2 (hông = giây). */
  function handsModel(handGap: number): PlayerModel {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'mixamorigHips';
    const right = new THREE.Bone();
    right.name = 'mixamorigRightHand';
    right.position.set(-handGap / 2, 1, 0);
    const left = new THREE.Bone();
    left.name = 'mixamorigLeftHand';
    left.position.set(handGap / 2, 1, 0);
    scene.add(hips, right, left);
    const track = (y0: number, y1: number, d: number) =>
      new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, d], [0, y0, 0, 0, y1, 0]);
    const clips = [
      new THREE.AnimationClip('idle', 1, [track(1, 1, 1)]),
      new THREE.AnimationClip('throw_in', 2, [track(0, 2, 2)]),
    ];
    return { scene, clips: new Map(clips.map((c) => [c.name, c])), speeds: {} };
  }
  const match = createMatch({
    home: starterLikeTeam,
    away: cpuEasyTeam,
    difficulty: 'easy',
    seed: 1,
  });

  it('chờ ném biên: đứng yên ở tư thế giơ bóng, hết cảnh thì nhả về clip lặp', () => {
    const p = match.players[2]!;
    const restart = {
      type: 'throw_in',
      team: p.team,
      spot: p.pos,
      takerId: p.id,
      startTick: 0,
      readyTick: 0,
    };
    const waiting = { ...match, phase: 'dead_ball', restart } as MatchState;
    const actor = new ModelActor(handsModel(0.3), p, new ModelMaterials());
    const hips = actor.root.getObjectByName('mixamorigHips')!;
    for (let i = 0; i < 120; i++) actor.update(1 / 60, p, waiting, 0);
    expect(hips.position.y).toBeCloseTo(1.2, 3);
    const playing = { ...match, phase: 'play', restart: null } as MatchState;
    for (let i = 0; i < 60; i++) actor.update(1 / 60, p, playing, 0);
    expect(hips.position.y).toBeCloseTo(1, 3);
  });

  it('hai tay khép → bóng giữa hai tay; tay buông → lệch ra ngoài tay phải', () => {
    const p = match.players[0]!;
    const out = new THREE.Vector3();
    const close = new ModelActor(handsModel(0.3), p, new ModelMaterials());
    expect(close.ballInHands(out)).toBe(true);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.y).toBeCloseTo(1, 6);
    const apart = new ModelActor(handsModel(0.8), p, new ModelMaterials());
    apart.ballInHands(out);
    expect(out.x).toBeLessThan(-0.4);
  });
});

describe('ModelActor — màu da/tóc từ avatar_seed', () => {
  function skinnedModel(names: readonly string[] = ['body']): PlayerModel {
    const scene = new THREE.Group();
    const root = new THREE.Bone();
    root.name = 'mixamorigHips';
    scene.add(root);
    for (const name of names) scene.add(skinnedMesh(name, root));
    return { scene, clips: new Map(), speeds: {} };
  }
  function skinnedMesh(name: string, root: THREE.Bone): THREE.SkinnedMesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    geo.setAttribute(
      'skinIndex',
      new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4),
    );
    geo.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.bind(new THREE.Skeleton([root]));
    return mesh;
  }

  it('gán material theo avatarSeed và cập nhật khi setAvatarSeed, dùng chung material cùng bảng màu', () => {
    const state = createMatch({
      home: starterLikeTeam,
      away: cpuEasyTeam,
      difficulty: 'easy',
      seed: 1,
    });
    const p1 = state.players[1]!;
    const p2 = state.players[2]!;
    const materials = new ModelMaterials();
    const model = skinnedModel();

    const a1 = new ModelActor(model, p1, materials, 'seed-alpha');
    const a2 = new ModelActor(model, p2, materials, 'seed-alpha');
    const mesh1 = a1.root.getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;
    const mesh2 = a2.root.getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;
    expect(mesh1.material).toBe(mesh2.material);

    const before = mesh1.material;
    a1.setAvatarSeed('ffff0000');
    expect(mesh1.material).not.toBe(before);
    materials.dispose();
  });

  /** Kiểu tóc/râu đang hiện của một cầu thủ (lưới Blender, F8). */
  const shown = (a: ModelActor) => {
    const out: string[] = [];
    a.root.traverse((o) => o instanceof THREE.SkinnedMesh && o.visible && out.push(o.name));
    return out.sort();
  };
  const EXTRA = [
    'body',
    ...Array.from({ length: 8 }, (_, k) => `hair_${k}`),
    ...[1, 2, 3, 4].map((k) => `beard_${k}`),
  ];

  it('lưới Blender: chỉ hiện mesh tóc / râu đúng miniface thẻ, mỗi bản clone riêng (F8)', () => {
    const state = createMatch({
      home: starterLikeTeam,
      away: cpuEasyTeam,
      difficulty: 'easy',
      seed: 1,
    });
    const materials = new ModelMaterials();
    const model = skinnedModel(EXTRA);
    // Tìm hai seed khác kiểu tóc, một seed có râu.
    const seeds = Array.from({ length: 50 }, (_, i) => `seed-${i}`);
    const a = seeds.find((x) => avatarSpec(x).beard > 0)!;
    const b = seeds.find((x) => avatarSpec(x).hairStyle !== avatarSpec(a).hairStyle)!;
    const expected = (seed: string) => {
      const { hairStyle, beard } = avatarSpec(seed);
      return ['body', `hair_${hairStyle}`, ...(beard > 0 ? [`beard_${beard}`] : [])].sort();
    };
    const actorA = new ModelActor(model, state.players[1]!, materials, a);
    const actorB = new ModelActor(model, state.players[2]!, materials, b);
    expect(shown(actorA)).toEqual(expected(a));
    expect(shown(actorB)).toEqual(expected(b));
    // Cùng seed → cùng kiểu; đổi seed thì đổi theo, không đụng bản clone kia.
    expect(shown(new ModelActor(model, state.players[3]!, materials, a))).toEqual(expected(a));
    actorA.setAvatarSeed(b);
    expect(shown(actorA)).toEqual(expected(b));
    expect(shown(actorB)).toEqual(expected(b));
    materials.dispose();
  });

  it('dáng mặt + dáng người theo seed: xương đầu, shape key; mỗi bản clone riêng (F8)', () => {
    const state = createMatch({
      home: starterLikeTeam,
      away: cpuEasyTeam,
      difficulty: 'easy',
      seed: 1,
    });
    const model = skinnedModel(['body', 'beard_1']);
    const head = new THREE.Bone();
    head.name = 'mixamorigHead';
    model.scene.children[0]!.add(head);
    for (const o of model.scene.children) {
      if (!(o instanceof THREE.SkinnedMesh)) continue;
      o.morphTargetDictionary = { build_heavy: 0, jaw: 1 };
      o.morphTargetInfluences = [0, 0];
    }
    const seeds = Array.from({ length: 200 }, (_, i) => `seed-${i}`);
    const slim = seeds.find((s) => avatarBuild(s) === 0 && avatarSpec(s).faceWidth === 17.5)!;
    const big = seeds.find((s) => avatarBuild(s) === 1 && avatarSpec(s).faceWidth === 20)!;
    const look = (a: ModelActor) => {
      const body = a.root.getObjectByName('body') as THREE.SkinnedMesh;
      return [a.root.getObjectByName('mixamorigHead')!.scale.x, ...body.morphTargetInfluences!];
    };
    const expected = (s: string) => [
      expect.closeTo(avatarSpec(s).faceWidth / 18.8, 6),
      avatarBuild(s),
      expect.closeTo((avatarSpec(s).jawRatio - 0.8) / 0.04, 6),
    ];
    const materials = new ModelMaterials();
    const a = new ModelActor(model, state.players[1]!, materials, slim);
    const b = new ModelActor(model, state.players[2]!, materials, big);
    expect(look(a)).toEqual(expected(slim));
    expect(look(b)).toEqual(expected(big));
    a.setAvatarSeed(big);
    expect(look(a)).toEqual(expected(big));
    a.setAvatarSeed(slim);
    expect(look(b)).toEqual(expected(big));
    expect(avatarBuild(big)).toBe(avatarBuild(big));
    materials.dispose();
  });

  it('số áo bám theo mặt lưng, kể cả dáng to con; thiếu xương ngực thì giữ tấm phẳng', () => {
    const scene = new THREE.Group();
    const spine = new THREE.Bone();
    spine.name = 'mixamorigSpine2';
    scene.add(spine);
    // "Lưng" phẳng ở z = −8, quay mặt ra sau; shape key đẩy ra −10.
    const geo = new THREE.PlaneGeometry(100, 100).rotateY(Math.PI).translate(0, 0, -8);
    const n = geo.getAttribute('position').count;
    geo.morphTargetsRelative = true;
    geo.morphAttributes.position = [
      new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, -2]).flat(), 3),
    ];
    for (const [k, v] of [
      ['skinIndex', 0],
      ['skinWeight', 1],
    ] as const)
      geo.setAttribute(
        k,
        new THREE.Uint16BufferAttribute(Array.from({ length: n }, () => [v, 0, 0, 0]).flat(), 4),
      );
    const back = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    back.morphTargetDictionary = { build_heavy: 0 };
    back.bind(new THREE.Skeleton([spine]));
    scene.add(back);
    expect(backPlateGeometry(scene, 0).getAttribute('position').getZ(40)).toBeCloseTo(-9.2, 3);
    expect(backPlateGeometry(scene, 1).getAttribute('position').getZ(40)).toBeCloseTo(-11.2, 3);
    expect(back.morphTargetInfluences).toEqual([0]);
    scene.remove(spine);
    expect(backPlateGeometry(scene, 0).getAttribute('position').getZ(40)).toBeCloseTo(-16, 3);
  });

  it('shader tô màu: dùng aRegion của lưới Blender, thiếu thì đoán vùng theo aRestPos', () => {
    const materials = new ModelMaterials();
    const m = materials.kit([1, 2, 3, 4, 5, 6]);
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\nvec4 diffuseColor = vec4( diffuse, opacity );',
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('attribute float _aregion;');
    expect(shader.fragmentShader).toContain(
      'vRegion > 0.5 ? int(vRegion - 0.5) : bodyRegionFrag(vRestPos)',
    );
    expect(shader.fragmentShader).toContain('vec4( kitColor(), opacity )');
    materials.dispose();
  });
});

describe('maskClip', () => {
  it('tách track thân dưới (hông, chân) khỏi thân trên', () => {
    const names = [
      'mixamorigHips.position',
      'mixamorigLeftUpLeg.quaternion',
      'mixamorigRightLeg.quaternion',
      'mixamorigLeftFoot.quaternion',
      'mixamorigRightToeBase.quaternion',
      'mixamorigSpine.quaternion',
      'mixamorigLeftArm.quaternion',
      'mixamorigHead.quaternion',
    ];
    const clip = new THREE.AnimationClip(
      'c',
      1,
      names.map((n) => new THREE.QuaternionKeyframeTrack(n, [0], [0, 0, 0, 1])),
    );
    expect(maskClip(clip, true).tracks.map((t) => t.name)).toEqual(names.slice(0, 5));
    expect(maskClip(clip, false).tracks.map((t) => t.name)).toEqual(names.slice(5));
  });
});

describe('đỡ bóng dựng bằng code', () => {
  it('biên độ lên nhanh, giữ, hạ về 0 trong ~0.5 s', () => {
    expect(receiveAmp(0)).toBe(0);
    expect(receiveAmp(RECEIVE_UP_SEC)).toBe(1);
    expect(receiveAmp(RECEIVE_UP_SEC + RECEIVE_HOLD_SEC / 2)).toBe(1);
    expect(receiveAmp(0.3)).toBeLessThan(1);
    expect(receiveAmp(0.3)).toBeGreaterThan(receiveAmp(0.4));
    expect(receiveAmp(RECEIVE_TOTAL_SEC)).toBe(0);
    expect(RECEIVE_TOTAL_SEC).toBeCloseTo(0.48, 5);
  });

  it('bóng thấp → má trong (xoay ngoài, cúi), bóng cao → đùi (nhấc nhiều, ngả sau)', () => {
    const low = receivePose(0.1);
    const high = receivePose(1);
    expect(receivePose(RECEIVE_THIGH_Z).upLeg).toEqual(low.upLeg);
    expect(low.upLeg[1]).toBeGreaterThan(0);
    expect(low.spine).toBeGreaterThan(0);
    expect(high.upLeg[0]).toBeLessThan(low.upLeg[0]);
    expect(high.spine).toBeLessThan(0);
  });

  it('chân đỡ nhấc đúng chiều rồi trả về tư thế cũ; clip một lần thì không chồng', () => {
    const state: MatchState = {
      ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 }),
      phase: 'play',
    };
    const p = state.players[2]!;
    const model = fakeModel();
    const mk = (n: string) => {
      const b = new THREE.Bone();
      b.name = n;
      model.scene.children[0]!.add(b);
      return b;
    };
    mk('mixamorigLeftUpLeg');
    mk('mixamorigRightUpLeg');
    // Mixer ghi đè xoay xương mỗi khung (như model thật): track đổi giá trị mỗi khung (mixer chỉ ghi khi giá trị đổi).
    for (const c of model.clips.values())
      for (const n of ['mixamorigLeftUpLeg', 'mixamorigRightUpLeg'])
        c.tracks.push(
          new THREE.QuaternionKeyframeTrack(
            `${n}.quaternion`,
            [0, 1],
            [0, 0, 0, 1, 0.001, 0, 0, 1],
          ),
        );
    const actor = new ModelActor(model, p, new ModelMaterials());
    const left = actor.root.getObjectByName('mixamorigLeftUpLeg')!;
    const right = actor.root.getObjectByName('mixamorigRightUpLeg')!;
    actor.update(0.5, p, state, 0);
    actor.receive('left', 0.1);
    for (let i = 0; i < 6; i++) actor.update(1 / 60, p, state, 0); // 0.1 s: đỉnh
    expect(left.rotation.x).toBeLessThan(-0.5);
    expect(right.rotation.x).toBeCloseTo(0, 2);
    for (let i = 0; i < 40; i++) actor.update(1 / 60, p, state, 0);
    expect(left.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.01);
    actor.receive('left', 0.1);
    actor.trigger('pass');
    actor.update(0.1, p, state, 0);
    expect(left.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.01);
  });
});

describe('receiveClipFor', () => {
  it('bóng thấp → receive/stall, bóng cao → đỡ gối; chân trái dùng bản _l; tất định theo seed', () => {
    expect(receiveClipFor(0.1, 'right', 0)).toBe('receive');
    expect(receiveClipFor(0.1, 'right', 1)).toBe('stall');
    expect(receiveClipFor(0.1, 'left', 2)).toBe('stall_alt_l');
    expect(receiveClipFor(0.1, 'left', 3)).toBe('receive_l');
    expect(receiveClipFor(RECEIVE_THIGH_Z, 'right', 0)).toBe('receive');
    expect(receiveClipFor(1, 'right', 0)).toBe('knee_trap');
    expect(receiveClipFor(1, 'left', 1)).toBe('knee_trap_alt_l');
    expect(receiveClipFor(1, 'left', 3)).toBe(receiveClipFor(1, 'left', 3));
  });
});
