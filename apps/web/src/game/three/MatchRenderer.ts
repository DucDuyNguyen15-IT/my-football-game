/**
 * Vẽ trận 3D bằng Three.js (ADR-0009): chỉ vẽ `MatchState` và đọc phím. Mọi luật/vật lý/AI nằm trong
 * `@pitch/sim`. Vòng lặp bước cố định: gom thời gian thực vào accumulator, chạy `step` đủ số tick
 * 1/60 s, rồi vẽ nội suy giữa tick trước và tick hiện tại (ARCHITECTURE §6).
 */
import * as THREE from 'three';
import {
  TICK_DT,
  createMatch,
  encodeInput,
  step,
  type MatchSetup,
  type MatchState,
  type PlayerState,
  type TeamSide,
} from '@pitch/sim';
import { eventPairs } from '../../features/pvp/netCore';
import type { NetMatch } from '../../features/pvp/useNetMatch';
import { CarriedBall, keepInPitch, legPush, type CarryInput, type Vec } from '../render/dribble';
import { motionEnabled, MotionRecorder, type MotionFrame } from '../render/motionLog';
import type { GraphicsSettings, MatchBridge } from '../bridge';
import {
  CONTROL_KEYS,
  NO_KEYS,
  actionKeysOnly,
  createBlindGuard,
  createTapLatch,
  isActionKey,
  keyForCode,
  keysToInput,
  mirrorKeys,
  type KeyState,
} from '../input/keyboard';
import {
  blendCamera,
  flipCamera,
  celebrationCamera,
  followCamera,
  initialCamera,
  setPieceAim,
  setPieceCamera,
  penaltyBlockers,
  type CameraState,
} from '../render/camera';
import { COLORS } from '../render/colors';
import { animationEvents, heldBall, type AnimEvent, type HeldBall } from '../render/animation';
import {
  chargeMeter,
  countdownRing,
  lerp,
  lerpPos,
  missingSkillStars,
  penaltyRing,
  setPieceContact,
  setPieceFoot,
  type PenaltyRing,
} from '../render/view';
import { formatFrameSummary, FrameStats, perfEnabled } from '../render/perf';
import { t } from '../../i18n/i18n';
import {
  REPLAY_START_TICKS,
  DEFAULT_REPLAY_CAMERA,
  REPLAY_CAMERA_MODES,
  ReplayBuffer,
  advanceReplay,
  nextReplayCamera,
  replayCamera,
  replayCameraModeForKey,
  replayFrame,
  replayFrames,
  startReplay,
  type Replay,
  type ReplayCameraMode,
} from '../render/replay';
import { HighlightRecorder, type HighlightClip } from '../render/highlights';
import { ActorKit, BALL_DRAW_RADIUS, headingFromFacing } from './actors';
import { ContactWidgetView } from './contactWidget';
import { CountdownRingView } from './countdown';
import { PenaltyRingView } from './penaltyRing';
import { SkillHintView } from './skillHint';
import { buildGrass, type Grass } from './grass';
import { buildPitch, NetRig } from './pitch';
import { loadPlayerModel, ModelActor, ModelMaterials, type PlayerModel } from './playerModel';
import { buildAdBoards, buildRoofs, buildStadium } from './stadium';
import { buildCrowd, type Crowd } from './crowd';
import {
  buildFloodSpots,
  buildSky,
  createPostFx,
  setFloodScale,
  setSkyLook,
  type PostFx,
} from './effects';
import { LIGHTING } from '../render/lighting';
import {
  DEFAULT_GRAPHICS,
  pixelRatioFor,
  resolveQuality,
  type QualitySettings,
} from '../render/quality';
import {
  buildTransitionSpec,
  detectTransition,
  summarizeFoul,
  type TransitionSpec,
} from '../render/transition';
import { CutHold } from '../render/cutHold';
import { flushPendingSub, queueSub, type PendingSub } from '../render/pendingSub';
import { DEFAULT_MATCH_SPEED, type MatchSpeed } from '@pitch/shared';
import { clampFrameDt } from '../render/matchLoop';

import { MatchStinger } from './stinger';
/** Phím giữ qua được replay (không phải nút hành động). */
const MOVE_KEYS: ReadonlySet<string> = new Set(['up', 'down', 'left', 'right', 'sprint']);
/** Độ phơi sáng khi tone mapping ACES (mức Cao) — giữ màu đội gần token thiết kế. */
const TONE_EXPOSURE = 1.15;
const MARKER_Y = 2.2;
const CHARGE_BAR_Y = 2.75;
/** Thanh lực ở góc máy tình huống cố định: độ cao (m) và tỉ lệ. */
const SET_PIECE_BAR_Y = 2.05;
const SET_PIECE_BAR_SCALE = 0.5;
/** Góc máy tình huống cố định: ẩn cầu thủ cách camera dưới chừng này mét (camera sau bóng 6,5 m). */
const SET_PIECE_HIDE_RADIUS = 4.5;
/** Tâm vòng đếm ngược (m): trên mũi tên người điều khiển và thanh lực. */
const COUNTDOWN_Y = 3.55;
/** Đường kính vòng đếm ngược theo mét trong cảnh; trên màn hình không nhỏ hơn COUNTDOWN_MIN_PX. */
const COUNTDOWN_SIZE = 0.95;
const COUNTDOWN_MIN_PX = 34;
/** Màu thanh lực: chuyền xanh dương, sút màu chanh (nút chính). */
/** Chuyền: xanh dương · chọc khe: tím · sút: màu nhấn (chanh). */
const CHARGE_COLORS = {
  ground: 0x5cc8ff,
  lob: 0x5cc8ff,
  through: 0xb78cff,
  shot: COLORS.accent,
} as const;
const DEBUG_REFRESH_MS = 250;
/** Bóng trượt giữa tay và vị trí sim trong chừng này giây (lúc bắt / ném), không nhảy cóc. */
const BALL_BLEND_SEC = 0.12;
/** Tốc độ (1/s) bóng đang dẫn bị đẩy lệch khỏi chân người khác. */
const LEG_PUSH_RATE = 60;
/** Bóng vừa có người khống chế mà cách chỗ vẽ quá mức này (m) là đặt lại bóng: nhảy luôn, không trượt. */
const BALL_CAPTURE_BLEND_MAX = 3;
/** Bóng trượt từ chỗ đang vẽ vào đường bóng của động tác kỹ thuật trong chừng này giây (F21). */
const TRICK_BLEND_SEC = 0.2;
/** Bán kính bóng trong clip Blender. */
const TRICK_BALL_RADIUS = 0.11;
/** Độ cao (m) của dòng "Cần x★" trên đầu cầu thủ. */
const HINT_Y = 2.15;
/** Thời gian lướt giữa góc truyền hình và góc sau lưng người đá. */
const SET_PIECE_BLEND_SEC = 0.6;
/** Cầu thủ khối (chưa có model): bóng cầm tay trước người chừng này mét, cao ngang ngực / trên đầu. */
const HELD_BALL_AHEAD = 0.35;
const CHEST_BALL_Y = 1.1;
const OVERHEAD_BALL_Y = 2.1;

/** Input rỗng đưa vào sim khi người chơi chưa nhìn thấy sân (đang giữ cảnh / stinger còn che). */
const BLIND_INPUT = keysToInput(NO_KEYS);

const isGoal = (a: MatchState, b: MatchState): boolean =>
  b.score.home + b.score.away > a.score.home + a.score.away;

/** Giải phóng geometry/material/texture của cả cây (dùng chung thì chỉ giải phóng một lần). */
function disposeTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line))
      return;
    geometries.add(obj.geometry as THREE.BufferGeometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats as THREE.Material[]) materials.add(m);
  });
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
    else if (obj instanceof THREE.InstancedMesh) obj.dispose();
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) {
    for (const value of Object.values(m)) {
      if (value instanceof THREE.Texture) value.dispose();
    }
    m.dispose();
  }
}

export class MatchRenderer {
  private prev: MatchState;
  private curr: MatchState;
  /** Lệnh thay người của đội nhà chờ bóng chết. */
  private pendingSub: PendingSub | null = null;
  private accumulator = 0;
  private lastTime = 0;
  private raf = 0;
  private cam: CameraState = initialCamera();
  /** Trọng số góc sau lưng tình huống cố định (0 = truyền hình) và góc máy đó (giữ lại khi lướt ra). */
  private setPieceW = 0;
  private setPieceCam: CameraState = initialCamera();
  /** Người đang ăn mừng: máy quay lia vào tới hết quãng dừng. */
  private celebrantId: string | null = null;
  /** Góc máy vừa vẽ (giữ nguyên khung lúc khép stinger khi đang quay cận người ăn mừng). */
  private view: CameraState = initialCamera();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 400);
  private readonly actors = new Map<string, THREE.Object3D>();
  /** Cầu thủ dùng model Mixamo (sau khi nạp xong `player.glb`); trống thì vẽ cầu thủ khối. */
  private readonly models = new Map<string, ModelActor>();
  private playerModel: PlayerModel | null = null;
  private readonly kit = new ActorKit();
  private readonly countdown: CountdownRingView;
  private readonly contactWidget: ContactWidgetView;
  private readonly transition: MatchStinger;
  private readonly ringPos = new THREE.Vector3();
  private readonly ringEdge = new THREE.Vector3();
  private modelMaterials: ModelMaterials | null = null;
  private disposed = false;
  private readonly ball: THREE.Mesh;
  /** Vị trí bóng khung hình trước, để xoay bóng theo quãng đường lăn. */
  private readonly ballLast = new THREE.Vector3();
  private readonly ballMoved = new THREE.Vector3();
  /** Vận tốc bóng đang vẽ (m/s, mặt sân). */
  private readonly ballVel = new THREE.Vector3();
  private readonly ballAxis = new THREE.Vector3();
  /** Bảng tạm dùng lại mỗi khung trong `draw` (tránh cấp phát). */
  private readonly prevById = new Map<string, PlayerState>();
  private readonly onPitch = new Set<string>();
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  /** Bầu trời, mái khán đài, đèn spot: chỉ hiện ở mức Cao. */
  private readonly highOnly: { sky: THREE.Object3D; roofs: THREE.Object3D; spots: THREE.Object3D };
  private readonly postFx: PostFx;
  private readonly nets = new NetRig();
  private readonly grass: Grass;
  private readonly crowd: Crowd;
  private readonly boards: ReturnType<typeof buildAdBoards>;
  private q: QualitySettings = resolveQuality(DEFAULT_GRAPHICS);
  private readonly ballShadow: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly penaltyRing: PenaltyRingView;
  private readonly skillHint: SkillHintView;
  private readonly chargeBar: ReturnType<ActorKit['createChargeBar']>;
  /** Bóng chuyển giữa tay và vị trí sim: trượt từ `ballBlendFrom` trong BALL_BLEND_SEC. */
  private ballInHands = false;
  private ballOwner: string | null = null;
  private ballBlend = 0;
  private readonly ballBlendFrom = new THREE.Vector3();
  private readonly ballTarget = new THREE.Vector3();
  /** Bóng đang dẫn (F19): nhịp chạm theo chân, và độ lệch vì chạm chân người khác. */
  /** `ball` null: bóng đang theo động tác của clip (F21), xong thì dựng lại. */
  private carried: { id: string; ball: CarriedBall | null } | null = null;
  private trickBlend = 0;
  private shiftHeld = false;
  private carryPush: Vec = { x: 0, y: 0 };

  private held: KeyState = { ...NO_KEYS };
  /** Nút hành động nhả lúc tạm dừng/mất focus khi đang nạp lực: vẫn coi là giữ tới khi bấm lại. */
  private ghostHold = false;
  private readonly taps = createTapLatch();
  private readonly blindGuard = createBlindGuard();
  /** Đội của người chơi này: PvP lấy từ `matched.side`, đấu máy luôn là `home`. */
  private get side(): TeamSide {
    return this.net?.side ?? 'home';
  }
  private readonly resizeObserver: ResizeObserver;
  private dprQuery: MediaQueryList | null = null;
  private debug: { el: HTMLElement; frames: number; at: number } | null = null;
  /** Đo FPS cả trận khi mở `/play?perf=1` (task 8.3); null khi chơi thường. */
  private perf: FrameStats | null = null;
  /** Đo riêng thời gian khung hình trong lúc chuyển cảnh khi bật `?perf=1`. */
  private transitionPerf: FrameStats | null = null;
  private perfReported = false;
  /** Soi chuyển động (`?motion=1`, review C5): ghi từng khung đã vẽ vào `window.__motionLog`. */
  private motion: MotionRecorder | null = null;
  private frameMs = 0;
  private locoFocusId: string | undefined;
  private focusHold: { id: string; until: number } | null = null;
  private camLook = { x: 0, y: 0, z: 0 };
  private readonly stingerEnabled =
    typeof window === 'undefined' ||
    new URLSearchParams(window.location.search).get('stinger') !== '0';
  /** Các tick gần nhất để phát lại bàn thắng; `replayAt` = tick bắt đầu phát lại (chờ bóng rung lưới). */
  private readonly history = new ReplayBuffer();
  /** Các pha nổi bật (bàn thắng, cứu thua, sút trúng đích) trong trần bộ nhớ. */
  private readonly highlights = new HighlightRecorder();
  private replayAt: number | null = null;
  private replay: Replay | null = null;
  private pendingReplay: Replay | null = null;
  private replayExiting = false;
  private replayCam: CameraState | null = null;
  private replayCamMode: ReplayCameraMode = DEFAULT_REPLAY_CAMERA;
  /** Chế độ chỉ xem lại một clip highlight từ màn kết quả (không chạy sim). */
  private readonly replayOnly: boolean;
  private replayDoneNotified = false;
  private skipReplay = false;
  private replayLabel: HTMLElement | null = null;
  private replayCamButtons = new Map<ReplayCameraMode, HTMLButtonElement>();
  private replayLive: HTMLElement | null = null;
  /** Khung hình giữ tạm ở nửa đầu stinger (trước `onCovered`) để che đoạn nhảy vị trí cầu thủ/bóng. */
  private frozen: { state: MatchState; cam: CameraState } | null = null;
  /** Lượt luân lưu đã có stinger (tránh bật hai lần cho cùng một lượt). */
  private shootoutTurnShown: number | null = null;
  /**
   * Pha phạm lỗi / bóng ra biên đang được diễn tiếp (người bị phạm lỗi té, bóng lăn qua vạch) trước
   * khi khép stinger; sim vẫn chạy phía sau.
   */
  private cutHold: CutHold | null = null;
  /** Nhãn trọng tài "PHẠM LỖI" (+ thẻ) trong lúc diễn tiếp pha phạm lỗi; tạo một lần, ẩn/hiện. */
  private foulCall: HTMLElement | null = null;
  private goalSide: 1 | -1 = 1;
  private goalScoredTeam: 'home' | 'away' = 'home';

  private readonly net?: NetMatch;
  /** Tốc độ trận máy (chốt từ server khi bắt đầu trận); PvP luôn 1×. */
  private readonly matchSpeed: MatchSpeed;

  constructor(
    private readonly parent: HTMLElement,
    setup: MatchSetup,
    private readonly bridge?: MatchBridge,
    graphics: GraphicsSettings = DEFAULT_GRAPHICS,
    private avatarSeeds?: ReadonlyMap<string, string>,
    /** Chế độ PvP: không chạy sim ở đây, chỉ vẽ state từ `net` (lockstep chạy trong onmessage của WS). */
    net?: NetMatch,
    speed: MatchSpeed = DEFAULT_MATCH_SPEED,
    /** Chế độ xem lại một highlight từ màn kết quả (không chạy sim, không ghi log). */
    replayClip?: HighlightClip,
    private readonly onReplayDone?: () => void,
  ) {
    this.net = net;
    this.matchSpeed = net ? DEFAULT_MATCH_SPEED : speed;
    this.replayOnly = replayClip !== undefined;
    if (replayClip && replayClip.frames.length > 0) {
      this.curr = replayClip.frames[0]!;
      this.replay = startReplay(replayClip.frames, replayClip.side, replayClip.goalIndex);
    } else {
      this.curr = createMatch(setup);
      bridge?.recorder?.reset();
    }
    this.prev = this.curr;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMappingExposure = TONE_EXPOSURE;
    this.renderer.domElement.style.display = 'block';
    parent.appendChild(this.renderer.domElement);
    // Ném giữa chừng (shader, postFx...) thì dọn canvas/context/listener đã tạo rồi ném lại (C4 F2).
    try {
      this.scene.background = new THREE.Color(COLORS.bg);
      this.scene.fog = new THREE.Fog(COLORS.bg, 70, 140);
      this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x0b1a10, 1.1);
      this.scene.add(this.hemi);
      // "Đèn pha" chính: chiếu chéo từ trên cao, đổ bóng cầu thủ xuống cỏ.
      const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
      sun.position.set(-18, 40, 22);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      // Bóng đổ mềm: bias nhỏ tránh sọc trên cỏ, normalBias tránh "bóng tách chân".
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.02;
      Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 28, bottom: -28, far: 120 });
      this.sun = sun;
      this.scene.add(sun);

      this.scene.add(buildPitch(this.nets), buildStadium());
      this.grass = buildGrass();
      this.scene.add(this.grass.object);
      this.crowd = buildCrowd();
      this.boards = buildAdBoards();
      this.scene.add(this.crowd.object, this.boards.object);
      this.highOnly = { sky: buildSky(), roofs: buildRoofs(), spots: buildFloodSpots() };
      this.scene.add(this.highOnly.sky, this.highOnly.roofs, this.highOnly.spots);
      this.postFx = createPostFx(this.renderer, this.scene, this.camera);
      for (const p of this.curr.players) this.addActor(p);
      const { kit } = this;
      this.ball = kit.createBall();
      this.ballShadow = kit.createBlobShadow();
      this.marker = kit.createMarker();
      this.chargeBar = kit.createChargeBar();
      this.countdown = new CountdownRingView(parent);
      this.contactWidget = new ContactWidgetView(parent);
      this.transition = new MatchStinger(parent, this.renderer);
      this.penaltyRing = new PenaltyRingView(parent);
      this.skillHint = new SkillHintView(parent);
      this.scene.add(this.ball, this.ballShadow, this.marker, this.chargeBar.group);

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(parent);
      this.setGraphics(graphics);

      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
      document.addEventListener('visibilitychange', this.onVisibility);
      this.watchDpr();
      if (perfEnabled(window.location.search)) {
        this.perf = new FrameStats();
        this.transitionPerf = new FrameStats();
      }
      if (import.meta.env.DEV || this.perf) this.createDebugOverlay();
      if (motionEnabled(window.location.search)) {
        this.motion = new MotionRecorder();
        (window as Window & { __motionLog?: MotionRecorder }).__motionLog = this.motion;
      }

      this.draw(this.prev, this.curr, 1, 0);
      this.render();
      if (!this.replayOnly) {
        this.transition.warmUp();
        this.bridge?.onState(this.curr);
      }
      this.raf = requestAnimationFrame(this.frame);
      void loadPlayerModel().then((model) => {
        if (!model) return;
        // Model dùng chung giữa các trận (cache ở playerModel.ts): không dispose khi rời trận.
        if (this.disposed) return;
        this.useModel(model);
      });
    } catch (e) {
      this.dispose();
      throw e;
    }
  }

  /** Nhân vật cho cầu thủ mới xuất hiện (đầu trận, người vào thay): model nếu đã nạp, không thì khối. */
  private addActor(p: PlayerState): THREE.Object3D {
    let root: THREE.Object3D;
    if (this.playerModel && this.modelMaterials) {
      const actor = new ModelActor(
        this.playerModel,
        p,
        this.modelMaterials,
        this.avatarSeeds?.get(p.id),
      );
      this.models.set(p.id, actor);
      root = actor.root;
    } else {
      root = this.kit.createPlayer(p);
    }
    this.actors.set(p.id, root);
    this.scene.add(root);
    return root;
  }

  /** Cập nhật màu da/tóc từ `avatar_seed` khi danh mục thẻ tải xong hoặc đổi trận. */
  setAvatarSeeds(seeds?: ReadonlyMap<string, string>): void {
    this.avatarSeeds = seeds;
    for (const [id, actor] of this.models) {
      actor.setAvatarSeed(seeds?.get(id));
    }
  }

  /**
   * Lệnh thay người từ React: hợp lệ về cấu trúc thì xếp chờ (một lệnh, lệnh mới thay lệnh cũ), chỉ áp khi
   * sim cho phép (bóng chết). Chạy cả lúc tạm dừng nên bóng đang chết thì áp ngay khung sau như trước.
   */
  private applyCommands(): void {
    // PvP: thay người đi qua WS (server áp ở khung có tick), client không tự áp.
    if (this.net) return;
    const before = this.pendingSub;
    for (const c of this.bridge?.takeCommands?.() ?? []) {
      this.pendingSub = c.type === 'cancel_sub' ? null : queueSub(this.curr, this.pendingSub, c);
    }
    const r = flushPendingSub(this.curr, this.pendingSub);
    this.pendingSub = r.pending;
    if (before !== this.pendingSub) this.bridge?.onPendingSub?.(this.pendingSub);
    if (!r.applied) return;
    // Log ghi tick áp dụng = tick của state ngay trước khi thay (server thay trước `step` của tick đó).
    this.bridge?.recorder?.sub(this.curr.tick, r.applied.outId, r.applied.benchSlot);
    this.curr = r.state;
    // Người vào đứng đúng chỗ người ra: không nội suy từ tick trước.
    this.prev = this.curr;
    this.bridge?.onState(this.curr);
  }

  /** Thay cầu thủ khối bằng model có hoạt ảnh (nạp xong sau khi trận đã chạy). */
  private useModel(model: PlayerModel): void {
    this.playerModel = model;
    const materials = new ModelMaterials();
    this.modelMaterials = materials;
    for (const p of this.curr.players) {
      const placeholder = this.actors.get(p.id);
      const actor = new ModelActor(model, p, materials, this.avatarSeeds?.get(p.id));
      if (placeholder) {
        actor.root.position.copy(placeholder.position);
        actor.root.rotation.y = placeholder.rotation.y;
        this.scene.remove(placeholder);
        disposeTree(placeholder);
      }
      this.actors.set(p.id, actor.root);
      this.models.set(p.id, actor);
      this.scene.add(actor.root);
    }
  }

  setGraphics(graphics: GraphicsSettings): void {
    const q = resolveQuality(graphics);
    this.q = q;
    this.transition.setPreset(graphics.preset);
    const { renderer, sun } = this;
    renderer.setPixelRatio(pixelRatioFor(q, window.devicePixelRatio));
    // Three r18x đã bỏ PCFSoftShadowMap (tự lùi về PCF và in cảnh báo, T12).
    const shadowType = THREE.PCFShadowMap;
    const toneMapping = q.postFx ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    const recompile =
      renderer.shadowMap.enabled !== q.shadows ||
      renderer.shadowMap.type !== shadowType ||
      renderer.toneMapping !== toneMapping;
    renderer.shadowMap.enabled = q.shadows;
    renderer.shadowMap.type = shadowType;
    renderer.toneMapping = toneMapping;
    if (sun.shadow.mapSize.x !== q.shadowMapSize) {
      sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      // Map cũ đúng kích thước cũ: bỏ đi để Three.js tạo lại.
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.highOnly.sky.visible = q.skyAndRoof;
    this.highOnly.roofs.visible = q.skyAndRoof;
    this.highOnly.spots.visible = q.floodSpots;
    this.grass.object.visible = q.grass3d;
    // Có vòm trời thì sương mù xa hơn để không phủ mất khán đài.
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.far = q.skyAndRoof ? 220 : 140;
    this.postFx.setBloom(q.bloomStrength);
    this.postFx.setAo(q.ssao);
    this.applyLighting(graphics);
    if (recompile) {
      // Material phải biên dịch lại shader khi đổi shadow map / tone mapping.
      this.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats as THREE.Material[]) m.needsUpdate = true;
      });
    }
    this.resize();
  }

  /** Ánh sáng theo thời điểm trận (đêm / hoàng hôn / ngày). */
  private applyLighting(graphics: GraphicsSettings): void {
    const l = LIGHTING[graphics.timeOfDay];
    const { scene, hemi, sun } = this;
    if (scene.background instanceof THREE.Color) scene.background.setHex(l.background);
    // Sương mù cùng màu chân trời để khán đài tan vào nền.
    scene.fog?.color.setHex(this.q.skyAndRoof ? l.skyHorizon : l.background);
    hemi.color.setHex(l.hemiSky);
    hemi.groundColor.setHex(l.hemiGround);
    hemi.intensity = l.hemiIntensity;
    sun.color.setHex(l.sunColor);
    sun.intensity = l.sunIntensity;
    sun.position.set(...l.sunPos);
    setSkyLook(this.highOnly.sky, l.skyHorizon, l.skyZenith, l.stars);
    setFloodScale(this.highOnly.spots, l.floodScale);
  }

  dispose(): void {
    this.disposed = true;
    this.reportPerf();
    if (!this.replayOnly) {
      this.bridge?.onHighlights?.(this.highlights.flush());
    }
    this.highlights.clear();
    this.history.clear();
    this.replay = null;
    this.pendingReplay = null;
    this.replayCamButtons.clear();
    this.replayLive = null;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    // Có thể gọi giữa chừng khi constructor ném: các phần chưa dựng là undefined.
    this.resizeObserver?.disconnect();
    this.postFx?.dispose();
    this.countdown?.dispose();
    this.contactWidget?.dispose();
    this.penaltyRing?.dispose();
    this.skillHint?.dispose();
    this.transition?.dispose();
    disposeTree(this.scene);
    this.modelMaterials?.dispose();
    this.renderer.dispose();
    // Trình duyệt chỉ cho ~16 WebGL context sống cùng lúc; trả ngay thay vì chờ GC.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.debug?.el.remove();
    this.replayLabel?.remove();
    this.foulCall?.remove();
    delete (this.parent as HTMLElement & { __matchRenderer?: MatchRenderer }).__matchRenderer;
    // Không xoá `window.__motionLog`: màn kết quả huỷ renderer ngay sau full_time, công cụ soi vẫn cần đọc log.
  }

  /**
   * Chuyển cảnh cho tình huống vừa phát hiện. Phạm lỗi / bóng ra biên từ bóng sống (`delaySec > 0`):
   * diễn tiếp khung bóng sống trước đó (`CutHold`) cho thấy pha bóng rồi mới khép stinger; còn lại khép
   * stinger ngay.
   */
  /** Sự kiện hoạt ảnh của sim → model; cầu thủ khối (không có model) bỏ qua. */
  private playAnim(e: AnimEvent): void {
    const m = this.models.get(e.playerId);
    if (e.clip === 'first_touch') m?.receive(e.foot, e.z);
    else if (e.clip === 'celebrate') {
      m?.celebrate();
      this.celebrantId = e.playerId;
    } else m?.trigger(e.clip);
  }

  private triggerTransition(spec: TransitionSpec): void {
    if (!this.stingerEnabled) {
      return;
    }
    // Luân lưu: mỗi lượt chỉ một stinger ("LUÂN LƯU" tính là lượt 1); dịch chuyển người sút sau đó
    // không bật lại (review L3).
    if (spec.kind === 'shootout' || spec.kind === 'shootout_turn') {
      if (spec.turn !== null && spec.turn === this.shootoutTurnShown) return;
      this.shootoutTurnShown = spec.turn;
    }
    const hold = this.cutHold;
    if (hold && !hold.started) {
      // Tình huống mới khi đang diễn tiếp: cắt cảnh luôn từ khung đang giữ.
      this.startStinger(spec);
      return;
    }
    if (spec.delaySec > 0 && !this.frozen && !hold) {
      this.cutHold = new CutHold(this.prev, this.curr, spec);
      this.showFoulCall(spec);
      return;
    }
    this.startStinger(spec);
  }

  /**
   * Bật stinger và giữ khung hình trước lúc đặt lại vị trí (khung đang diễn tiếp, hoặc `this.prev`) tới
   * đúng thời điểm stinger che kín 100% (`onCovered`), sau đó cắt camera sang vị trí bóng mới.
   */
  private startStinger(spec: TransitionSpec): void {
    const hold = this.cutHold;
    if (hold) {
      hold.started = true;
      this.hideFoulCall();
    }
    const holdState = hold?.state ?? this.frozen?.state ?? this.prev;
    const holdCam = this.frozen?.cam ?? (this.celebrantId ? this.view : this.cam);
    this.transition.play(spec, {
      onCovered: () => {
        this.frozen = null;
        this.endCutHold();
        this.cam = followCamera(this.cam, this.curr.ball.pos, 100);
        // Sân đang bị che: vào thẳng góc sau lưng, không lướt.
        this.setPieceW = setPieceAim(this.curr, this.side) ? 1 : 0;
      },
    });
    this.frozen = { state: holdState, cam: holdCam };
  }

  /** Tiến cảnh diễn tiếp; đủ độ trễ thì khép stinger. Hết hiệp/hết trận giữa chừng thì bỏ. */
  private advanceCutHold(dt: number): void {
    const hold = this.cutHold;
    if (!hold) return;
    if (!hold.started && (this.curr.phase === 'half_time' || this.curr.phase === 'full_time')) {
      this.endCutHold();
      return;
    }
    hold.advance(dt);
    // Bóng đã sống lại trong lúc giữ (máy thực hiện sớm): cắt luôn, không đè stinger lên pha bóng.
    const resumed = this.curr.phase === 'play';
    if (!hold.started && (hold.ready || resumed)) this.startStinger(hold.spec);
  }

  private endCutHold(): void {
    const hold = this.cutHold;
    if (!hold) return;
    this.cutHold = null;
    this.hideFoulCall();
    const victimId = hold.foul?.victimId;
    const actor = victimId ? this.actors.get(victimId) : undefined;
    if (actor && victimId && !this.models.has(victimId)) actor.rotation.x = 0;
  }

  /** Cầu thủ khối (chưa nạp model, không có clip ngã): nghiêng đổ người bị phạm lỗi về trước. */
  private applyFallTilt(): void {
    const hold = this.cutHold;
    const victimId = hold?.foul?.victimId;
    if (!hold || !victimId || this.models.has(victimId)) return;
    const actor = this.actors.get(victimId);
    if (!actor) return;
    // Nghiêng quanh trục X cục bộ sau khi đã xoay hướng mặt (Y) → đổ đúng về phía trước mặt.
    if (actor.rotation.order !== 'YXZ') actor.rotation.order = 'YXZ';
    actor.rotation.x = hold.victimTilt();
  }

  /** Nhãn "PHẠM LỖI" kiểu trọng tài thổi còi, kèm thẻ vàng/đỏ (nếu rút) trong lúc diễn tiếp. */
  private showFoulCall(spec: TransitionSpec): void {
    const foul = spec.foul;
    if (!foul) return;
    let el = this.foulCall;
    if (!el) {
      // Class HUD chung (styles/ui.css, features/play/play.css).
      el = document.createElement('div');
      el.className = 'hud-panel foul-call';
      el.setAttribute('role', 'status');
      this.parent.appendChild(el);
      this.foulCall = el;
    }
    // Dựng bằng textContent (không innerHTML) vì có số áo từ dữ liệu trận.
    const span = (cls: string, text?: string): HTMLSpanElement => {
      const s = document.createElement('span');
      s.className = cls;
      if (text === undefined) s.setAttribute('aria-hidden', 'true');
      else s.textContent = text;
      return s;
    };
    el.replaceChildren(
      span('foul-call__whistle'),
      span(
        'display foul-call__text',
        spec.kind === 'penalty' ? t('hud.foulPenalty') : t('hud.foul'),
      ),
    );
    if (foul.card) {
      const label = foul.card === 'red' ? t('hud.cardRedUpper') : t('hud.cardYellowUpper');
      const num = foul.bookedNumber !== null ? t('hud.bookedNum', { num: foul.bookedNumber }) : '';
      el.append(
        span(`foul-call__card foul-call__card--${foul.card}`),
        span('foul-call__who', label + num),
      );
    }
    el.hidden = false;
  }

  private hideFoulCall(): void {
    if (this.foulCall) this.foulCall.hidden = true;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const name = keyForCode(e.code);
    // Tạm dừng: để mũi tên điều khiển menu (nhóm radio thay người), không chặn. Phím di chuyển vẫn
    // ghi là đang giữ (trình duyệt chỉ lặp phím bấm sau cùng) để "Tiếp tục" không phải bấm lại.
    if (!this.net && this.bridge?.isPaused()) {
      if (name && MOVE_KEYS.has(name)) this.held = { ...this.held, [name]: true };
      return;
    }
    // PvP không tạm dừng: đang thao tác trong ngăn thay người (role=dialog) thì để phím cho ngăn,
    // kẻo mũi tên bị chặn và không chọn được cầu thủ bằng bàn phím (C4 G3).
    // Chỉ nhường mũi tên: WASD/phím hành động vẫn điều khiển cầu thủ (C4 F3).
    if (
      this.net &&
      e.code.startsWith('Arrow') &&
      e.target instanceof Element &&
      e.target.closest('[role="dialog"]')
    )
      return;
    if (this.replayOnly) return;
    if (!this.net && (this.replay || this.pendingReplay)) {
      // Đang phát lại: C xoay vòng 3 góc camera, 1–3 chọn trực tiếp, S bỏ qua; phím trận không tính vào trận.
      if (!e.repeat && e.code === 'KeyC') {
        e.preventDefault();
        this.setReplayCameraMode(nextReplayCamera(this.replayCamMode));
        return;
      }
      const pickedCam = !e.repeat ? replayCameraModeForKey(e.code) : null;
      if (pickedCam) {
        e.preventDefault();
        this.setReplayCameraMode(pickedCam);
        return;
      }
      if (e.code === CONTROL_KEYS.pass) this.skipReplay = true;
      if (name) {
        e.preventDefault();
        // Phím di chuyển/chạy nhanh vẫn ghi (không vào sim) để hết replay không phải bấm lại (B5a V3);
        // nút hành động thì không (S vừa bỏ qua replay vừa là chuyền).
        if (MOVE_KEYS.has(name)) this.held = { ...this.held, [name]: true };
      }
      return;
    }
    if (!name) return;
    // Mũi tên không cuộn trang.
    e.preventDefault();
    if (!e.repeat) this.taps.press(name);
    this.held = { ...this.held, [name]: true };
    if (isActionKey(name)) this.ghostHold = false;
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const name = keyForCode(e.code);
    if (!name) return;
    // Đang nạp lực (S/A/D) mà nhả phím trong menu tạm dừng: không tính là nhả, kẻo mở lại là bóng đi.
    if (!this.net && this.bridge?.isPaused() && isActionKey(name) && this.isCharging()) {
      this.ghostHold = true;
      return;
    }
    this.held = { ...this.held, [name]: false };
    this.blindGuard.release(name);
  };

  private isCharging(): boolean {
    return this.curr.passCharge[this.side] !== null || this.curr.shotChargeTicks[this.side] > 0;
  }

  /** Mất focus (Alt+Tab) thì trình duyệt không gửi keyup — coi như nhả hết phím. */
  private readonly onBlur = (): void => {
    if (this.replayOnly) return;
    if (this.net) {
      // Không có sự kiện nhả phím: bỏ hết phím và báo server đứng yên (research R2).
      this.held = { ...NO_KEYS };
      this.taps.consume();
      this.net.releaseInput();
      return;
    }
    // Đang nạp lực thì giữ nút hành động (mất focus cũng tự tạm dừng; lý do như ở onKeyUp).
    this.ghostHold = this.isCharging();
    this.held = this.ghostHold ? actionKeysOnly(this.held) : { ...NO_KEYS };
    this.taps.consume();
    this.blindGuard.clear();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.onBlur();
  };

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const frameMs = this.lastTime === 0 ? 0 : now - this.lastTime;
    this.frameMs = frameMs;
    const dt = this.lastTime === 0 ? 0 : clampFrameDt(frameMs);
    if (frameMs > 0 && !this.bridge?.isPaused()) {
      this.transition.recordFrame(frameMs);
      if (this.perf) {
        // Không tính lúc tạm dừng; hết trận thì in kết quả một lần.
        if (this.curr.phase === 'full_time') this.reportPerf();
        else {
          this.perf.record(frameMs);
          if (this.transition.isActive()) this.transitionPerf?.record(frameMs);
        }
      }
    } else if (this.perf && this.curr.phase === 'full_time') {
      this.reportPerf();
    }
    this.lastTime = now;
    if (this.replayOnly) {
      this.frameReplay(dt);
      if (this.debug) this.refreshDebug(now);
      return;
    }
    if (this.net) {
      this.frameNet(dt);
      if (this.debug) this.refreshDebug(now);
      return;
    }
    this.applyCommands();

    const activeDt = this.bridge?.isPaused() ? 0 : dt;
    // Sim, hoạt ảnh trận sống và giữ cảnh chạy theo tốc độ đã chốt; chuyển cảnh & phát lại theo giờ thật.
    const simDt = activeDt * this.matchSpeed;
    this.transition.update(activeDt);

    if (this.replay) {
      this.frameReplay(activeDt);
      if (this.debug) this.refreshDebug(now);
      return;
    }
    if (this.pendingReplay) {
      // Đang khép stinger "XEM LẠI": dừng sim ở điểm giao bóng, vẽ khung bàn thắng giữ lại tới khi onCovered.
      this.accumulator = 0;
      this.taps.consume();
      if (this.skipReplay) {
        this.pendingReplay = null;
        this.skipReplay = false;
        this.exitReplayWithTransition();
      }
      const hold = this.frozen?.state ?? this.curr;
      const holdCam = this.frozen?.cam;
      this.draw(hold, hold, 1, activeDt, activeDt, holdCam);
      this.render();
      if (this.debug) this.refreshDebug(now);
      return;
    }
    if (this.bridge?.isPaused()) {
      // Tạm dừng: không chạy sim, không dồn thời gian; phím bấm trong menu không tính vào trận.
      this.accumulator = 0;
      this.taps.consume();
    } else {
      // Stinger còn che sân: sim đứng (tình huống cố định không bị thực hiện sau màn che). Đang giữ
      // cảnh (phạm lỗi, bóng ra biên, bàn thắng) hoặc còn che: người chơi chưa thấy sân mới nên phím
      // không vào sim — sim vẫn chạy (cầu thủ đã được đặt sẵn vào vị trí, luật 2; review H1, foul-delay 1).
      const hiding = this.transition.isHidingPlay();
      const blind = hiding || this.cutHold !== null;
      if (hiding) this.accumulator = 0;
      else this.accumulator += simDt;
      // Nút hành động bấm/giữ lúc chưa thấy sân phải nhả rồi bấm lại mới tính (không tự đá lúc màn mở).
      if (blind) this.blindGuard.cover(this.held);
      const input = blind
        ? BLIND_INPUT
        : keysToInput(this.blindGuard.filter(this.taps.sample(this.held)));
      if (blind) this.taps.consume();
      let ticked = false;
      while (this.accumulator >= TICK_DT) {
        this.prev = this.curr;
        if (this.prev.phase !== 'full_time') this.bridge?.recorder?.tick(input);
        this.curr = step(this.curr, input);
        this.accumulator -= TICK_DT;
        ticked = true;
        const anim = animationEvents(this.prev, this.curr);
        for (const e of anim) this.playAnim(e);
        const hlChanged = this.highlights.record(this.prev, this.curr);
        if (this.curr.phase === 'full_time' && this.prev.phase !== 'full_time') {
          this.bridge?.onHighlights?.(this.highlights.flush());
        } else if (hlChanged) {
          this.bridge?.onHighlights?.(this.highlights.snapshot());
        }
        if (isGoal(this.prev, this.curr)) {
          this.onGoal();
        } else {
          const tr = detectTransition(this.prev, this.curr, { replay: this.q.replay });
          if (tr) this.triggerTransition(tr);
        }
        this.syncFoulCall();
        // Sau bàn thắng: lưu ảnh chụp cảnh đang diễn tiếp (bóng rung lưới) cho đuôi replay (review M2).
        this.history.push(this.curr);
        if (this.replayAt !== null && this.curr.tick >= this.replayAt) {
          this.beginReplay();
          break;
        }
      }
      if (ticked) {
        this.taps.consume();
        this.bridge?.onState(this.curr);
      }
      // Lượt nạp lực đã hết (hết giờ tự đá, mất bóng) mà phím "giữ hộ" chưa được bấm lại: nhả.
      if (this.ghostHold && !this.isCharging()) {
        this.ghostHold = false;
        this.held = { ...this.held, pass: false, lob: false, shoot: false, through: false };
      }
    }
    this.advanceCutHold(simDt);
    if (this.pendingReplay) {
      const hold = this.frozen?.state ?? this.curr;
      const holdCam = this.frozen?.cam;
      this.draw(hold, hold, 1, activeDt, activeDt, holdCam);
    } else if (this.frozen) {
      this.draw(this.frozen.state, this.frozen.state, 1, activeDt, activeDt, this.frozen.cam);
      this.applyFallTilt();
    } else if (this.cutHold) {
      // Diễn tiếp pha bóng: camera vẫn bám bóng đang lăn.
      this.draw(this.cutHold.state, this.cutHold.state, 1, simDt, simDt);
      this.applyFallTilt();
    } else {
      this.draw(this.prev, this.curr, this.accumulator / TICK_DT, simDt, simDt);
    }
    this.render();
    if (this.debug) this.refreshDebug(now);
  };

  /**
   * Vòng vẽ PvP: gửi input khi đổi, lấy state trễ từ `net` rồi vẽ. Không accumulator, không tạm dừng,
   * không replay/stinger/giữ cảnh (cutHold), không ghostHold/blindGuard (A12): sim chạy
   * liên tục ở server nên không có lúc nào "chưa nhìn thấy sân".
   */
  private frameNet(dt: number): void {
    const net = this.net!;
    // Góc sau lưng người đá không đảo (sim hiểu phím theo hướng nhìn người đá), chỉ camera trận đảo.
    const mirror = this.side === 'away' && !setPieceAim(this.curr, this.side);
    const input = keysToInput(mirrorKeys(this.taps.sample(this.held), mirror));
    this.taps.consume();
    net.sendInput(encodeInput(input));
    const d = net.display(dt);
    if (d && d.curr.tick !== this.curr.tick) {
      // Khung vẽ chậm hơn 1/60 s hoặc con trỏ đuổi kịp thì nhảy qua vài tick: xét sự kiện từng cặp
      // để không mất clip sút/chuyền và hiệu ứng bàn thắng (C4 G1). Nhảy xa (rejoin) thì chỉ cặp cuối.
      for (const [a, b] of eventPairs(this.curr.tick, d, (t) => net.stateAt(t))) {
        const anim = animationEvents(a, b);
        for (const e of anim) this.playAnim(e);
        const hlChanged = this.highlights.record(a, b);
        if (b.phase === 'full_time' && a.phase !== 'full_time') {
          this.bridge?.onHighlights?.(this.highlights.flush());
        } else if (hlChanged) {
          this.bridge?.onHighlights?.(this.highlights.snapshot());
        }
        if (isGoal(a, b)) this.goalFx(a, b);
      }
      this.bridge?.onState(d.curr);
    }
    if (d) {
      this.prev = d.prev;
      this.curr = d.curr;
    }
    this.draw(this.prev, this.curr, d ? d.alpha : 1, dt);
    this.render();
  }

  private render(): void {
    const covered = this.transition.isFullyCovering();
    if (!covered) {
      if (this.q.postFx) this.postFx.render();
      else this.renderer.render(this.scene, this.camera);
    }
    this.transition.render(covered);
    if (this.motion) this.recordMotion(covered);
  }

  private recordMotion(covered: boolean): void {
    const players: Record<string, [number, number, number, string]> = {};
    for (const [id, a] of this.actors)
      players[id] = [a.position.x, a.position.z, a.rotation.y, this.models.get(id)?.clipName ?? ''];
    const c = this.camera.position;
    const b = this.ball.position;
    let focus: MotionFrame['focus'];
    const thrower = this.curr.restart?.throwRunUp ? this.curr.restart.takerId : undefined;
    const now = Date.now();
    for (const id of this.actors.keys())
      if (this.models.get(id)?.isReceiving) this.focusHold = { id, until: now + 1300 };
    // Giữ người đỡ trong khung ~1,3 s sau lúc chạm để clip cận cảnh bám theo được cả pha.
    const recv = this.focusHold && this.focusHold.until > now ? this.focusHold.id : undefined;
    const fid = recv ?? thrower;
    const fa = fid ? this.actors.get(fid) : undefined;
    if (fid && fa) {
      const v = new THREE.Vector3(fa.position.x, 0.9, fa.position.z).project(this.camera);
      focus = { kind: recv ? 'receive' : 'throw', id: fid, sx: (v.x + 1) / 2, sy: (1 - v.y) / 2 };
    } else {
      // Không có đỡ bóng / ném biên: soi di chuyển — người đang quay đầu, đi bộ, hoặc chạy dáng 1/2.
      const kinds = ['walk', 'run', 'run_alt'] as const;
      const want = kinds[Math.floor(now / 3000) % kinds.length]!;
      let found: { kind: NonNullable<MotionFrame['focus']>['kind']; id: string } | undefined;
      for (const id of this.actors.keys()) {
        const c = this.models.get(id)?.clipName ?? '';
        if (c.includes('_turn_')) found = { kind: 'turn', id };
        else if (!found && c === want && (!this.locoFocusId || this.locoFocusId === id))
          found = { kind: want, id };
        if (found?.kind === 'turn' && c.endsWith('_180')) break;
      }
      this.locoFocusId = found && found.kind !== 'turn' ? found.id : undefined;
      const a = found ? this.actors.get(found.id) : undefined;
      if (found && a) {
        const v = new THREE.Vector3(a.position.x, 0.9, a.position.z).project(this.camera);
        focus = { kind: found.kind, id: found.id, sx: (v.x + 1) / 2, sy: (1 - v.y) / 2 };
      }
    }
    this.motion!.record({
      t: Date.now(),
      ms: this.frameMs,
      tick: this.curr.tick,
      phase: this.curr.phase,
      mode: this.replay
        ? 'replay'
        : this.frozen || this.cutHold || this.pendingReplay
          ? 'hold'
          : 'live',
      covered: covered || this.transition.isHidingPlay(),
      cam: [c.x, c.y, c.z],
      look: [this.camLook.x, this.camLook.y, this.camLook.z],
      ball: [b.x, b.y, b.z],
      players,
      focus,
    });
  }

  /** Bắt đầu phát lại quay chậm: khép stinger "XEM LẠI", khi che kín (`onCovered`) mới mở cảnh replay. */
  private beginReplay(): void {
    this.replayAt = null;
    const prepared = startReplay(replayFrames(this.history.frames()), this.goalSide);
    this.replayCam = null;
    this.skipReplay = false;
    this.accumulator = 0;
    // Giữ phím di chuyển (keyup trong replay vẫn nhả); nút hành động thì xoá.
    const h = this.held;
    this.held = {
      ...NO_KEYS,
      up: h.up,
      down: h.down,
      left: h.left,
      right: h.right,
      sprint: h.sprint,
    };
    this.taps.consume();

    if (!this.stingerEnabled) {
      this.replay = prepared;
      this.showReplayLabel(true);
      return;
    }

    this.pendingReplay = prepared;
    const holdState = this.prev;
    const holdCam = this.celebrantId ? this.view : this.cam;
    this.transition.play(buildTransitionSpec('replay_in', { team: this.goalScoredTeam }), {
      onCovered: () => {
        this.frozen = null;
        if (!this.pendingReplay) return;
        this.replay = this.pendingReplay;
        this.pendingReplay = null;
        this.replayCam = null;
        this.replayExiting = false;
        this.showReplayLabel(true);
      },
    });
    this.frozen = { state: holdState, cam: holdCam };
  }

  /** Đổi góc camera phát lại; cắt thẳng (`replayCam = null`) để không lướt qua lưới. */
  setReplayCameraMode(mode: ReplayCameraMode): void {
    if (this.replayCamMode === mode) return;
    this.replayCamMode = mode;
    this.replayCam = null;
    this.syncReplayCameraUi();
  }

  /** Nạp lại một clip highlight mới (từ modal màn kết quả) mà không tạo lại WebGL context. */
  loadHighlight(clip: HighlightClip): void {
    if (!this.replayOnly || clip.frames.length === 0) return;
    this.replay = startReplay(clip.frames, clip.side, clip.goalIndex);
    this.replayCam = null;
    this.replayDoneNotified = false;
    this.curr = clip.frames[0]!;
    this.prev = this.curr;
  }

  private frameReplay(dt: number): void {
    const before = this.replay;
    if (!before) return;
    if (this.replayExiting) {
      // Đang đóng stinger "GIAO BÓNG": giữ khung hình cuối của replay cho tới khi onCovered gọi finishReplay().
      const { prev, curr, alpha } = replayFrame(before);
      const ball = lerpPos(prev.ball.pos, curr.ball.pos, alpha);
      const ballZ = Math.max(0, lerp(prev.ball.z, curr.ball.z, alpha));
      this.replayCam = replayCamera(
        this.replayCam,
        ball,
        before.side,
        dt,
        this.replayCamMode,
        ballZ,
      );
      this.draw(prev, curr, alpha, dt, 0, this.replayCam);
      this.render();
      return;
    }
    const r = advanceReplay(before, dt);
    // Hoạt ảnh sút/chuyền/bắt bóng ở các tick vừa phát qua.
    for (let i = Math.floor(before.head) + 1; i <= Math.floor(r.head); i++) {
      const a = r.frames[i - 1];
      const b = r.frames[i];
      if (!a || !b) continue;
      for (const e of animationEvents(a, b)) this.playAnim(e);
    }
    if (r.crossedGoal) {
      const { ball } = r.frames[r.goalIndex] ?? this.curr;
      this.nets.hit(r.side, new THREE.Vector3(ball.pos.x, BALL_DRAW_RADIUS + ball.z, ball.pos.y));
    }
    const { prev, curr, alpha } = replayFrame(r);
    const ball = lerpPos(prev.ball.pos, curr.ball.pos, alpha);
    const ballZ = Math.max(0, lerp(prev.ball.z, curr.ball.z, alpha));
    this.replayCam = replayCamera(this.replayCam, ball, r.side, dt, this.replayCamMode, ballZ);
    // Hoạt ảnh chạy chậm cùng nhịp phát lại.
    this.draw(prev, curr, alpha, dt, (r.head - before.head) * TICK_DT, this.replayCam);
    this.render();
    this.replay = r;
    if (this.replayOnly) {
      if (r.done && !this.replayDoneNotified) {
        this.replayDoneNotified = true;
        this.onReplayDone?.();
      }
      return;
    }
    if (r.done || this.skipReplay) this.exitReplayWithTransition();
  }

  /** Thoát khỏi phát lại (tự kết thúc hoặc bấm `S` bỏ qua) bằng stinger "GIAO BÓNG". */
  private exitReplayWithTransition(): void {
    if (!this.stingerEnabled) {
      this.finishReplay();
      return;
    }
    if (this.replayExiting) return;
    this.replayExiting = true;
    this.skipReplay = false;
    this.showReplayLabel(false);
    this.transition.play(
      buildTransitionSpec('replay_out', { team: this.curr.restart?.team ?? null }),
      {
        onCovered: () => {
          this.finishReplay();
        },
      },
    );
  }

  private finishReplay(): void {
    this.replay = null;
    this.pendingReplay = null;
    this.replayExiting = false;
    this.replayCam = null;
    this.skipReplay = false;
    this.frozen = null;
    this.history.clear();
    // Sim đang đứng giữa quãng dừng sau bàn thắng: chạy nốt (không input, vẫn ghi cho replay) tới lúc
    // xếp giao bóng để cảnh mở ra là giao bóng, không phải cầu thủ đứng chờ.
    while (this.curr.deadPause) {
      this.bridge?.recorder?.tick(BLIND_INPUT);
      this.curr = step(this.curr, BLIND_INPUT);
    }
    // Quay về đúng trạng thái sim đang dừng ở giữa sân, cắt camera ngay lúc màn che kín.
    this.prev = this.curr;
    this.accumulator = 0;
    this.cam = followCamera(this.cam, this.curr.ball.pos, 100);
    this.celebrantId = null;
    this.setPieceW = 0;
    this.showReplayLabel(false);
  }

  private replayCamLabel(mode: ReplayCameraMode): string {
    return t(`replay.cam.${mode}`);
  }

  private syncReplayCameraUi(): void {
    for (const [mode, btn] of this.replayCamButtons) {
      const active = mode === this.replayCamMode;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-on', active);
    }
    if (this.replayLive) {
      this.replayLive.textContent = t('replay.camChanged', {
        cam: this.replayCamLabel(this.replayCamMode),
      });
    }
  }

  /** Nhãn "PHÁT LẠI" + nút chọn 3 góc camera ở cạnh dưới trong lúc quay chậm. */
  private showReplayLabel(on: boolean): void {
    if (!on) {
      this.replayLabel?.remove();
      this.replayLabel = null;
      this.replayCamButtons.clear();
      this.replayLive = null;
      return;
    }
    if (this.replayLabel) {
      this.syncReplayCameraUi();
      return;
    }
    const el = document.createElement('div');
    el.className = 'hud-panel replay-tag';
    el.setAttribute('role', 'status');

    const dot = document.createElement('span');
    dot.className = 'replay-tag__dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'display replay-tag__text';
    text.textContent = t('hud.replayTag');

    const group = document.createElement('div');
    group.className = 'replay-tag__cams';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('replay.camGroupAria'));

    this.replayCamButtons.clear();
    REPLAY_CAMERA_MODES.forEach((mode, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = mode === this.replayCamMode;
      btn.className = `replay-tag__cam${active ? ' is-on' : ''}`;
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = `${idx + 1} ${this.replayCamLabel(mode)}`;
      btn.addEventListener('click', () => this.setReplayCameraMode(mode));
      this.replayCamButtons.set(mode, btn);
      group.appendChild(btn);
    });

    const cycleHint = document.createElement('span');
    cycleHint.className = 'keyhint';
    const cycleKbd = document.createElement('kbd');
    cycleKbd.className = 'kbd';
    cycleKbd.textContent = 'C';
    cycleHint.append(cycleKbd, t('replay.camCycle'));

    const skipHint = document.createElement('span');
    skipHint.className = 'keyhint';
    const skipKbd = document.createElement('kbd');
    skipKbd.className = 'kbd';
    skipKbd.textContent = 'S';
    skipHint.append(skipKbd, t('hud.replaySkip'));

    const live = document.createElement('span');
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    this.replayLive = live;

    el.append(dot, text, group, cycleHint, skipHint, live);
    this.parent.appendChild(el);
    this.replayLabel = el;
  }

  /** Lưới rung + khán giả reo (dùng chung đấu máy và PvP); `prev` cho vị trí bóng trước khi sim đặt lại. */
  private goalFx(prev: MatchState, curr: MatchState): void {
    const prevBall = prev.ball;
    const side: 1 | -1 = prevBall.pos.x >= 0 ? 1 : -1;
    this.goalSide = side;
    this.goalScoredTeam = curr.score.home > prev.score.home ? 'home' : 'away';
    const netY = Math.max(-2.7, Math.min(2.7, prevBall.pos.y));
    this.nets.hit(side, new THREE.Vector3(side * 30, BALL_DRAW_RADIUS + prevBall.z, netY));
    this.crowd.cheer();
  }

  /**
   * Bàn thắng vừa được ghi (tick này): sim bắt đầu quãng dừng `GOAL_PAUSE_TICKS` (bóng rung lưới, cầu
   * thủ chậm dần tại chỗ) rồi mới xếp giao bóng — stinger giao bóng tự bật lúc đó (`detectTransition`).
   * Phát lại bắt đầu sau `REPLAY_START_TICKS`, gần hết quãng dừng (đã thấy người ghi bàn ăn mừng). Luân lưu không phát lại.
   */
  private onGoal(): void {
    this.endCutHold();
    this.goalFx(this.prev, this.curr);
    if (this.q.replay && this.curr.phase !== 'shootout') {
      this.replayAt = this.curr.tick + REPLAY_START_TICKS;
    }
  }

  /** Nhãn "PHẠM LỖI" trong quãng dừng sau phạm lỗi của sim; hết quãng dừng (đã đặt bóng) thì ẩn. */
  private syncFoulCall(): void {
    const plan = this.curr.deadPause?.plan;
    if (plan?.type !== 'free_kick' && plan?.type !== 'penalty') {
      this.hideFoulCall();
    } else if (!this.prev.deadPause) {
      const foul = summarizeFoul(this.prev, this.curr);
      this.showFoulCall(buildTransitionSpec(plan.type, { team: plan.team, foul }));
    }
  }

  /** Vẽ trạng thái nội suy: `alpha` = 0 là tick trước, 1 là tick hiện tại. */
  private draw(
    prev: MatchState,
    curr: MatchState,
    alpha: number,
    dt: number,
    animDt = dt,
    cameraOverride?: CameraState,
  ): void {
    const { prevById, onPitch } = this;
    prevById.clear();
    onPitch.clear();
    for (const p of prev.players) prevById.set(p.id, p);

    // Góc máy sau lưng: ẩn cầu thủ đứng sát camera (trừ người đá) để không che khung hình.
    const near = this.setPieceW > 0.5 && !cameraOverride ? this.camera.position : null;
    // Phạt đền: thêm ẩn cầu thủ nằm trên đường nhìn camera → khung (vẫn giữ vị trí sim).
    const blockers =
      near && curr.restart?.type === 'penalty'
        ? penaltyBlockers(this.setPieceCam, curr.players, curr.restart.takerId)
        : null;
    for (const p of curr.players) {
      const actor = this.actors.get(p.id) ?? this.addActor(p);
      onPitch.add(p.id);
      const pos = lerpPos((prevById.get(p.id) ?? p).pos, p.pos, alpha);
      actor.position.set(pos.x, 0, pos.y);
      actor.visible =
        !near ||
        p.id === curr.restart?.takerId ||
        (Math.hypot(pos.x - near.x, pos.y - near.z) > SET_PIECE_HIDE_RADIUS &&
          !blockers?.has(p.id));
      const model = this.models.get(p.id);
      if (model) model.update(animDt, p, curr, headingFromFacing(p.facing));
      else actor.rotation.y = headingFromFacing(p.facing);
    }
    // Người bị thẻ đỏ / bị thay rời sân: giải phóng phần riêng của model (số áo, skeleton, mixer).
    for (const [id, actor] of this.actors) {
      if (onPitch.has(id)) continue;
      this.scene.remove(actor);
      this.actors.delete(id);
      this.models.get(id)?.dispose();
      this.models.delete(id);
    }

    const controlled = this.actors.get(curr.controlledId[this.side]);
    this.marker.visible =
      controlled !== undefined && !curr.autopilot && !cameraOverride && this.setPieceW === 0;
    if (controlled) {
      const bob = Math.sin(performance.now() / 180) * 0.08;
      this.marker.position.set(controlled.position.x, MARKER_Y + bob, controlled.position.z);
    }

    const meter = controlled && !cameraOverride ? chargeMeter(curr, this.side) : null;
    const bar = this.chargeBar;
    bar.group.visible = meter !== null;
    if (meter && controlled) {
      // Góc máy sau lưng: thanh sát đỉnh đầu, nhỏ lại (camera chỉ cách vài mét).
      const close = this.setPieceW > 0.5;
      bar.group.position.set(
        controlled.position.x,
        close ? SET_PIECE_BAR_Y : CHARGE_BAR_Y,
        controlled.position.z,
      );
      bar.group.scale.setScalar(close ? SET_PIECE_BAR_SCALE : 1);
      bar.group.quaternion.copy(this.camera.quaternion);
      bar.fill.scale.x = Math.max(0.001, meter.fill);
      bar.fillMat.color.setHex(CHARGE_COLORS[meter.kind]);
    }

    const ground = lerpPos(prev.ball.pos, curr.ball.pos, alpha);
    const z = Math.max(0, lerp(prev.ball.z, curr.ball.z, alpha));
    // Sim đặt bóng ở chân người giữ; thủ môn ôm bóng / người ném biên thì vẽ bóng trong tay.
    const held = heldBall(curr);
    const inHands = held !== null && this.handBall(curr, held, this.ballTarget);
    if (!inHands) this.ballTarget.set(ground.x, BALL_DRAW_RADIUS + z, ground.y);
    // Sim đặt bóng thẳng vào chân người vừa khống chế (cách tới ~1 m, rơi từ trên cao xuống): trượt
    // vào thay vì giật trong một tick (C5 G2). Nhảy xa (đặt lại bóng sau màn che) thì không trượt.
    const wasCarried = this.carried !== null;
    if (inHands || !this.carryBall(curr, animDt)) this.carried = null;
    const owner = curr.ballOwnerId;
    const captured =
      !this.carried &&
      owner !== this.ballOwner &&
      owner !== null &&
      this.ball.position.distanceTo(this.ballTarget) < BALL_CAPTURE_BLEND_MAX;
    this.ballOwner = owner;
    // Vừa chuyền/sút/bị lấy bóng: bóng đang vẽ theo nhịp chân, trượt về đường bóng của sim.
    const released =
      wasCarried &&
      !this.carried &&
      this.ball.position.distanceTo(this.ballTarget) < BALL_CAPTURE_BLEND_MAX;
    if (this.carried) this.ballBlend = 0;
    if (inHands !== this.ballInHands || captured || released) {
      this.ballInHands = inHands;
      this.ballBlendFrom.copy(this.ball.position);
      this.ballBlend = BALL_BLEND_SEC;
    }
    this.ballBlend = Math.max(0, this.ballBlend - dt);
    if (this.ballBlend > 0) {
      const t = 1 - this.ballBlend / BALL_BLEND_SEC;
      this.ball.position.lerpVectors(this.ballBlendFrom, this.ballTarget, t);
    } else {
      this.ball.position.copy(this.ballTarget);
    }
    const moved = this.ballMoved.copy(this.ball.position).sub(this.ballLast).setY(0);
    const dist = moved.length();
    if (dist > 1e-4 && dist < 2) {
      const axis = this.ballAxis.set(moved.z, 0, -moved.x).normalize();
      this.ball.rotateOnWorldAxis(axis, dist / BALL_DRAW_RADIUS);
    }
    if (dt > 0 && dist < 2) this.ballVel.copy(moved).divideScalar(dt);
    this.ballLast.copy(this.ball.position);
    const drawnZ = Math.max(0, this.ball.position.y - BALL_DRAW_RADIUS);
    this.ballShadow.position.set(this.ball.position.x, 0.015, this.ball.position.z);
    this.ballShadow.scale.setScalar(1 / (1 + drawnZ * 0.35));

    if (dt > 0 && !cameraOverride) this.cam = followCamera(this.cam, ground, dt);
    // Góc sau lưng người đá: lướt vào/ra trong SET_PIECE_BLEND_SEC; `this.cam` vẫn bám bóng để quay về mượt.
    const setPiece = cameraOverride ? null : setPieceAim(curr, this.side);
    const flip = this.side === 'away' ? -1 : 1;
    // Ăn mừng dùng chung cơ chế lướt góc với tình huống cố định (hai việc không trùng lúc).
    if (!curr.deadPause && !cameraOverride) this.celebrantId = null;
    const star =
      !cameraOverride && this.celebrantId
        ? curr.players.find((p) => p.id === this.celebrantId)
        : undefined;
    this.setPieceW = Math.min(
      1,
      Math.max(0, this.setPieceW + (setPiece || star ? dt : -dt) / SET_PIECE_BLEND_SEC),
    );
    if (setPiece) this.setPieceCam = setPieceCamera(setPiece.spot, setPiece.aim, setPiece.type);
    else if (star) this.setPieceCam = celebrationCamera(star.pos, star.facing, flip);
    const match = flip < 0 ? flipCamera(this.cam) : this.cam;
    const view =
      cameraOverride ??
      (this.setPieceW > 0 ? blendCamera(match, this.setPieceCam, this.setPieceW) : match);
    this.view = view;
    const { pos, look } = view;
    const dolly = cameraOverride ? { y: 0, z: 0 } : this.transition.currentDollyOffset();
    this.nets.update(animDt);
    const timeSec = performance.now() / 1000;
    if (this.grass.object.visible) this.grass.update(look.x, look.z, timeSec);
    this.crowd.update(animDt, timeSec, this.q.crowd);
    this.boards.update(timeSec);
    this.camera.position.set(pos.x, pos.y + dolly.y, pos.z + flip * dolly.z);
    this.camera.lookAt(look.x, look.y, look.z);
    this.camLook = look;
    this.drawCountdown(cameraOverride || this.cutHold ? null : countdownRing(this.curr, this.side));
    // Điểm chạm: chỉ khi sân không bị chuyển cảnh che / giữ khung.
    const contact =
      cameraOverride || this.cutHold || this.frozen || this.transition.isActive()
        ? null
        : setPieceContact(this.curr, this.side);
    if (contact) this.contactWidget.show(contact, setPieceFoot(this.curr));
    else this.contactWidget.hide();
    this.drawPenaltyRing(
      cameraOverride || this.cutHold || this.frozen ? null : penaltyRing(this.curr, this.side),
    );
    this.drawSkillHint(cameraOverride !== null && cameraOverride !== undefined);
  }

  /** Bấm Shift mà thiếu sao: hiện "Cần x★" trên đầu người đang dẫn bóng. */
  private drawSkillHint(hidden: boolean): void {
    const { curr, camera, ringPos } = this;
    const need = missingSkillStars(curr, this.side);
    if (need !== null && !this.shiftHeld) {
      this.skillHint.start(need, curr.controlledId[this.side]);
    }
    this.shiftHeld = !!curr.input[this.side].adjust;
    const actor = this.skillHint.playerId ? this.actors.get(this.skillHint.playerId) : undefined;
    if (!actor || hidden || this.cutHold || curr.phase !== 'play') {
      this.skillHint.hide();
      return;
    }
    ringPos.set(actor.position.x, HINT_Y, actor.position.z);
    ringPos.project(camera);
    const { clientWidth: w, clientHeight: h } = this.parent;
    this.skillHint.place(((ringPos.x + 1) / 2) * w, ((1 - ringPos.y) / 2) * h);
  }

  /** Vòng ngắm phạt đền: chiếu tâm (sim x, y, z cao → Three x, y cao, z) và một điểm mép ra màn hình. */
  private drawPenaltyRing(ring: PenaltyRing | null): void {
    if (!ring) {
      this.penaltyRing.hide();
      return;
    }
    const { camera, ringPos, ringEdge } = this;
    camera.updateMatrixWorld();
    ringPos.set(ring.x, ring.z, ring.y);
    ringEdge.set(ring.x, ring.z + ring.radius, ring.y);
    ringPos.project(camera);
    ringEdge.project(camera);
    if (ringPos.z < -1 || ringPos.z > 1) {
      this.penaltyRing.hide();
      return;
    }
    const w = this.parent.clientWidth;
    const h = this.parent.clientHeight;
    const r = Math.hypot((ringEdge.x - ringPos.x) * (w / 2), (ringEdge.y - ringPos.y) * (h / 2));
    this.penaltyRing.show(((ringPos.x + 1) / 2) * w, ((1 - ringPos.y) / 2) * h, r, ring.color);
  }

  /**
   * Vòng đếm ngược trên đầu thủ môn đang ôm bóng / người đá phạt của đội người chơi: SVG đè lên
   * canvas, đặt tại điểm trên đầu cầu thủ chiếu ra màn hình (gọi sau khi đã đặt camera khung này).
   */
  private drawCountdown(ring: ReturnType<typeof countdownRing>): void {
    const actor = ring ? this.actors.get(ring.playerId) : undefined;
    if (!ring || !actor) {
      this.countdown.hide();
      return;
    }
    const { camera, ringPos, ringEdge } = this;
    camera.updateMatrixWorld();
    ringPos.set(actor.position.x, COUNTDOWN_Y, actor.position.z);
    // Điểm cách tâm nửa đường kính theo phương ngang của camera, để đổi mét → px ở đúng độ sâu đó.
    ringEdge
      .setFromMatrixColumn(camera.matrixWorld, 0)
      .multiplyScalar(COUNTDOWN_SIZE / 2)
      .add(ringPos);
    ringPos.project(camera);
    ringEdge.project(camera);
    if (ringPos.z < -1 || ringPos.z > 1) {
      this.countdown.hide();
      return;
    }
    const w = this.parent.clientWidth;
    const h = this.parent.clientHeight;
    const size = Math.max(COUNTDOWN_MIN_PX, Math.abs(ringEdge.x - ringPos.x) * w);
    this.countdown.show(ring, ((ringPos.x + 1) / 2) * w, ((1 - ringPos.y) / 2) * h, size);
  }

  /**
   * Bóng của người đang dẫn: đặt `ballTarget` theo nhịp chân của model. False nếu không phải lúc dẫn
   * bóng (bóng chết, không ai giữ, cầu thủ khối) — khi đó vẽ theo sim.
   */
  private carryBall(curr: MatchState, dt: number): boolean {
    const id = curr.ballOwnerId;
    const model = id === null ? undefined : this.models.get(id);
    const p = curr.players.find((q) => q.id === id);
    if (id === null || !model || !p || curr.phase !== 'play' || curr.deadPause) return false;
    const h = model.root.rotation.y;
    const at = this.actors.get(id)!.position;
    const input: CarryInput = {
      heading: { x: Math.sin(h), y: Math.cos(h) },
      speed: Math.hypot(p.vel.x, p.vel.y),
      push: curr.dribbleTouch,
      contact: (minSec, foot) => model.nextContact(minSec, foot),
    };
    const b = this.ball.position;
    const trick = model.trickBall();
    if (trick) {
      if (this.carried?.id !== id || this.carried.ball) {
        this.carried = { id, ball: null };
        this.trickBlend = 1;
      }
      // Vào động tác: bóng trượt từ chỗ đang vẽ vào đường bóng của clip.
      this.trickBlend = Math.max(0, this.trickBlend - dt / TRICK_BLEND_SEC);
      const y = BALL_DRAW_RADIUS + Math.max(0, trick.z - TRICK_BALL_RADIUS);
      this.ballTarget.set(at.x + trick.x, y, at.z + trick.y);
      const g = keepInPitch({ x: this.ballTarget.x, y: this.ballTarget.z });
      this.ballTarget.set(g.x, y, g.y);
      this.ballTarget.lerp(b, Math.min(1, this.trickBlend));
      return true;
    }
    if (this.carried?.id !== id || !this.carried.ball) {
      const near = b.distanceTo(this.ballTarget) < BALL_CAPTURE_BLEND_MAX;
      const from = near ? b : this.ballTarget;
      const v = this.ballVel;
      const rel = { x: from.x - at.x, y: from.z - at.z };
      const vel = near ? { x: v.x - p.vel.x, y: v.z - p.vel.y } : { x: 0, y: 0 };
      this.carried = { id, ball: new CarriedBall(rel, vel, input) };
      this.carryPush = { x: 0, y: 0 };
    }
    const rel = this.carried.ball!.step(dt, input);
    const ball = { x: at.x + rel.x, y: at.z + rel.y };
    const others = [...this.actors].filter(([k]) => k !== id).map(([, a]) => a.position);
    const push = legPush(
      ball,
      others.map((o) => ({ x: o.x, y: o.z })),
    );
    // Đẩy lệch dần trong vài khung để bóng trượt quanh chân, không giật.
    const f = 1 - Math.exp(-LEG_PUSH_RATE * dt);
    this.carryPush.x += (push.x - this.carryPush.x) * f;
    this.carryPush.y += (push.y - this.carryPush.y) * f;
    const g = keepInPitch({ x: ball.x + this.carryPush.x, y: ball.y + this.carryPush.y });
    this.ballTarget.set(g.x, this.ballTarget.y, g.y);
    return true;
  }

  /** Điểm bóng trong tay người cầm: theo xương tay của model, cầu thủ khối thì trước ngực/trên đầu. */
  private handBall(state: MatchState, held: HeldBall, out: THREE.Vector3): boolean {
    if (this.models.get(held.playerId)?.ballInHands(out)) return true;
    const actor = this.actors.get(held.playerId);
    const p = state.players.find((q) => q.id === held.playerId);
    if (!actor || !p) return false;
    const y = held.grip === 'throw_in' ? OVERHEAD_BALL_Y : CHEST_BALL_Y;
    out.set(
      actor.position.x + p.facing.x * HELD_BALL_AHEAD,
      y,
      actor.position.z + p.facing.y * HELD_BALL_AHEAD,
    );
    return true;
  }

  /**
   * Kéo cửa sổ sang màn hình khác DPR mà kích thước CSS không đổi thì ResizeObserver không báo:
   * nghe media query `resolution` của DPR hiện tại, đổi thì đặt lại pixel ratio và nghe mức mới.
   */
  private watchDpr(): void {
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.dprQuery.addEventListener('change', this.onDprChange);
  }

  private readonly onDprChange = (): void => {
    this.watchDpr();
    this.resize();
  };

  private resize(): void {
    const w = this.parent.clientWidth;
    const h = this.parent.clientHeight;
    if (w === 0 || h === 0) return;
    // Zoom trình duyệt / kéo sang màn hình khác đổi devicePixelRatio (review B5a V2).
    this.renderer.setPixelRatio(pixelRatioFor(this.q, window.devicePixelRatio));
    this.renderer.setSize(w, h);
    this.postFx.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.transition.resize(w, h);
  }

  /** In FPS trung bình / 1% thấp nhất ra console (một lần: lúc hết trận hoặc khi rời trận). */
  private reportPerf(): void {
    if (!this.perf || this.perfReported) return;
    const summary = this.perf.summary();
    if (!summary) return;
    this.perfReported = true;
    console.info(formatFrameSummary(summary));
    const trSummary = this.transitionPerf?.summary();
    if (trSummary) {
      console.info(formatFrameSummary(trSummary).replace('[perf]', '[perf:transition]'));
    }
  }

  /** Overlay FPS khi dev hoặc `?perf=1`. */
  private createDebugOverlay(): void {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'absolute',
      left: '8px',
      top: '8px',
      padding: '4px 6px',
      background: '#000000aa',
      color: COLORS.text,
      font: '13px ui-monospace, monospace',
      pointerEvents: 'none',
      zIndex: '5',
    });
    const mem = this.renderer.info.memory;
    el.dataset.geometries = String(mem.geometries);
    el.dataset.textures = String(mem.textures);
    this.parent.appendChild(el);
    this.debug = { el, frames: 0, at: performance.now() };
    (this.parent as HTMLElement & { __matchRenderer?: MatchRenderer }).__matchRenderer = this;
  }

  private refreshDebug(now: number): void {
    const d = this.debug;
    if (!d) return;
    d.frames++;
    if (now - d.at < DEBUG_REFRESH_MS) return;
    const fps = Math.round((d.frames * 1000) / (now - d.at));
    d.frames = 0;
    d.at = now;
    const { curr } = this;
    const mem = this.renderer.info.memory;
    d.el.dataset.geometries = String(mem.geometries);
    d.el.dataset.textures = String(mem.textures);
    d.el.textContent = `FPS ${fps} · tick ${curr.tick} · ${curr.phase} · ${curr.score.home}–${curr.score.away}`;
  }
}
