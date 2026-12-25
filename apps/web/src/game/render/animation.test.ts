import { describe, expect, it } from 'vitest';
import {
  createMatch,
  cpuEasyTeam,
  starterLikeTeam,
  type MatchState,
  type PlayerState,
} from '@pitch/sim';
import {
  JOG_CLIP_SPEED,
  RUN_MIN_SPEED,
  SPRINT_LEAN_MIN_SPEED,
  WALK_MAX_SPEED,
  CELEBRATE_CLIPS,
  animationEvents,
  celebrateClipFor,
  diveClip,
  heldBall,
  locomotionFor,
  runStyleFor,
  turnClipFor,
} from './animation';

const base = (): MatchState => ({
  ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 }),
  phase: 'play',
  restart: null,
  ballDead: false,
});
const v = (x: number, y: number) => ({ x, y });
const withPlayer = (s: MatchState, id: string, over: Partial<PlayerState>): MatchState => ({
  ...s,
  players: s.players.map((p) => (p.id === id ? { ...p, ...over } : p)),
});
const player = (s: MatchState, id: string) => s.players.find((p) => p.id === id)!;

describe('locomotionFor', () => {
  const p = (vel: { x: number; y: number }, facing = v(1, 0), position: 'MF' | 'GK' = 'MF') =>
    ({ ...player(base(), 'home-P3'), vel, facing, position }) as PlayerState;

  it('đứng yên → idle (thủ môn: gk_idle)', () => {
    expect(locomotionFor(p(v(0, 0))).clip).toBe('idle');
    expect(locomotionFor(p(v(0.1, 0), v(1, 0), 'GK')).clip).toBe('gk_idle');
  });

  it('chạy về phía trước → jog, tốc độ phát theo tốc độ chạy', () => {
    const run = locomotionFor(p(v(JOG_CLIP_SPEED * 2, 0)));
    expect(run.clip).toBe('jog');
    expect(run.timeScale).toBeCloseTo(2);
  });

  it('chạy lùi / chạy ngang theo hướng so với mặt', () => {
    expect(locomotionFor(p(v(-3, 0))).clip).toBe('jog_back');
    // Mặt hướng +x (sim), trái của nhân vật là −y sim (z thế giới = sim y, camera nhìn từ +z).
    expect(locomotionFor(p(v(0, -3))).clip).toBe('strafe_left');
    expect(locomotionFor(p(v(0, 3))).clip).toBe('strafe_right');
  });

  it('có clip đi bộ / chạy nhanh thì dùng theo tốc độ, phát khớp tốc độ bước đo được', () => {
    const speeds = { walk: 1.5, run: 6 };
    const walk = locomotionFor(p(v(WALK_MAX_SPEED - 0.5, 0)), speeds);
    expect(walk.clip).toBe('walk');
    expect(walk.timeScale).toBeCloseTo((WALK_MAX_SPEED - 0.5) / 1.5);
    expect(locomotionFor(p(v(3, 0)), speeds).clip).toBe('jog');
    expect(locomotionFor(p(v(5, 0)), speeds).clip).toBe('run');
    const sprint = locomotionFor(p(v(7.5, 0)), speeds);
    expect(sprint).toMatchObject({ clip: 'run', lean: 0 });
    expect(sprint.timeScale).toBeCloseTo(7.5 / 6);
  });

  it('thiếu clip chạy nhanh → jog, cúi người về trước khi chạy nhanh', () => {
    const sprint = locomotionFor(p(v(SPRINT_LEAN_MIN_SPEED + 2, 0)));
    expect(sprint.clip).toBe('jog');
    expect(sprint.lean).toBeGreaterThan(0.1);
    expect(locomotionFor(p(v(4, 0))).lean).toBe(0);
    expect(locomotionFor(p(v(1, 0))).clip).toBe('jog');
  });

  it('quanh ngưỡng đổi clip: giữ clip đang phát, không nhảy qua lại', () => {
    const speeds = { run: 5.7 };
    const at = (speed: number, current: 'jog' | 'run') =>
      locomotionFor(p(v(speed, 0)), speeds, current).clip;
    expect(at(RUN_MIN_SPEED, 'jog')).toBe('jog');
    expect(at(RUN_MIN_SPEED, 'run')).toBe('run');
    expect(at(RUN_MIN_SPEED + 0.5, 'jog')).toBe('run');
    expect(at(RUN_MIN_SPEED - 0.5, 'run')).toBe('jog');
  });

  it('nhích chậm quanh ngưỡng đứng (C5 G1): đang đứng thì vẫn đứng, đang chạy thì chạy tiếp tới khi dừng hẳn', () => {
    const gk = (speed: number, current?: 'gk_idle' | 'jog') =>
      locomotionFor(p(v(speed, 0), v(1, 0), 'GK'), {}, current).clip;
    expect(gk(0.5, 'gk_idle')).toBe('gk_idle');
    expect(gk(0.55, 'gk_idle')).toBe('gk_idle');
    expect(gk(0.7, 'gk_idle')).toBe('jog');
    expect(gk(0.5, 'jog')).toBe('jog');
    expect(gk(0.3, 'jog')).toBe('gk_idle');
  });

  it('chạy chéo quanh ranh giới tới/ngang: giữ clip đang phát', () => {
    // forward = cos(góc) ≈ 0,45 và 0,55: nằm trong vùng đệm quanh 0,5.
    const dir = (fwd: number, current: 'jog' | 'strafe_right') =>
      locomotionFor(p(v(3 * fwd, 3 * Math.sqrt(1 - fwd * fwd))), {}, current).clip;
    expect(dir(0.45, 'jog')).toBe('jog');
    expect(dir(0.55, 'strafe_right')).toBe('strafe_right');
    expect(dir(0.2, 'jog')).toBe('strafe_right');
    expect(dir(0.8, 'strafe_right')).toBe('jog');
  });

  it('chạy lùi chéo quanh ranh giới lùi/ngang: giữ clip đang phát', () => {
    const back = (fwd: number, current: 'jog_back' | 'strafe_right') =>
      locomotionFor(p(v(3 * fwd, 3 * Math.sqrt(1 - fwd * fwd))), {}, current).clip;
    expect(back(-0.45, 'jog_back')).toBe('jog_back');
    expect(back(-0.55, 'strafe_right')).toBe('strafe_right');
    expect(back(-0.2, 'jog_back')).toBe('strafe_right');
    expect(back(-0.8, 'strafe_right')).toBe('jog_back');
  });
});

describe('dáng chạy / clip quay / chạy chéo', () => {
  const p = (vel: { x: number; y: number }, id = 'home-P3') =>
    ({ ...player(base(), 'home-P3'), id, vel, facing: v(1, 0) }) as PlayerState;

  it('dáng chạy chọn tất định theo id và có cả hai dáng trong một đội', () => {
    expect(runStyleFor('home-P3')).toBe(runStyleFor('home-P3'));
    const ids = base().players.map((x) => x.id);
    const styles = new Set(ids.map(runStyleFor));
    expect(styles).toEqual(new Set(['run', 'run_alt']));
    const alt = ids.find((id) => runStyleFor(id) === 'run_alt')!;
    const speeds = { run: 4.5, run_alt: 5.7 };
    expect(locomotionFor(p(v(5, 0), alt), speeds).clip).toBe('run_alt');
    expect(locomotionFor(p(v(5, 0), alt), { run: 4.5 }).clip).toBe('run');
  });

  it('clip quay theo góc và tốc độ: trái/phải/180, đi bộ hay chạy', () => {
    const all = () => true;
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(turnClipFor(deg(40), 3, all)).toBeNull();
    expect(turnClipFor(deg(90), 1.5, all)).toBe('walk_turn_left');
    expect(turnClipFor(deg(-90), 1.5, all)).toBe('walk_turn_right');
    expect(turnClipFor(deg(-90), 5, all)).toBe('run_turn_right');
    expect(turnClipFor(deg(170), 5, all)).toBe('run_turn_180');
    expect(turnClipFor(deg(-170), 1, all)).toBe('walk_turn_180');
    // Thiếu clip của dáng đó thì dùng clip bên kia; thiếu cả hai thì không quay.
    expect(turnClipFor(deg(90), 5, (c) => c === 'walk_turn_left')).toBe('walk_turn_left');
    expect(turnClipFor(deg(90), 5, () => false)).toBeNull();
  });

  it('chạy chéo 30–60° dùng clip chéo khi có, không có thì như cũ', () => {
    const speeds = {
      jog_diag_fwd_left: 2.6,
      jog_diag_fwd_right: 2.7,
      jog_diag_back_left: 2.4,
      jog_diag_back_right: 2.2,
    };
    const c = Math.SQRT1_2; // 45°
    // Mặt +x: trái nhân vật là −y sim.
    expect(locomotionFor(p(v(3 * c, -3 * c)), speeds).clip).toBe('jog_diag_fwd_left');
    expect(locomotionFor(p(v(3 * c, 3 * c)), speeds).clip).toBe('jog_diag_fwd_right');
    expect(locomotionFor(p(v(-3 * c, -3 * c)), speeds).clip).toBe('jog_diag_back_left');
    expect(locomotionFor(p(v(-3 * c, 3 * c)), speeds).clip).toBe('jog_diag_back_right');
    // Lệch ngang rung quanh 0: giữ bên đang phát, không lật trái/phải.
    const wob = locomotionFor(p(v(3 * c, 0.3)), speeds, 'jog_diag_fwd_left');
    expect(wob.clip).toBe('jog_diag_fwd_left');
    expect(locomotionFor(p(v(3, 0.3)), speeds).clip).toBe('jog');
    expect(locomotionFor(p(v(-3, 0.3)), speeds).clip).toBe('jog_back');
    expect(locomotionFor(p(v(3 * c, 3 * c))).clip).toBe('jog');
  });
});

describe('heldBall', () => {
  it('thủ môn giữ bóng trong vòng cấm nhà → cầm tay; ra ngoài vòng cấm → không', () => {
    const s = { ...base(), ballOwnerId: 'home-GK' };
    expect(heldBall(s)).toEqual({ playerId: 'home-GK', grip: 'keeper' });
    expect(heldBall(withPlayer(s, 'home-GK', { pos: v(0, 0) }))).toBeNull();
    expect(heldBall({ ...base(), ballOwnerId: 'home-P3' })).toBeNull();
  });

  it('chờ ném biên: tới điểm ném rồi mới cầm bóng qua đầu, đang đi tới thì bóng còn ở vạch', () => {
    const restart = {
      type: 'throw_in',
      team: 'home',
      spot: v(0, 34),
      takerId: 'home-P3',
      startTick: 0,
      readyTick: 0,
    };
    const s = { ...base(), restart } as MatchState;
    expect(heldBall(withPlayer(s, 'home-P3', { pos: v(0, 33.4) }))).toEqual({
      playerId: 'home-P3',
      grip: 'throw_in',
    });
    expect(heldBall(withPlayer(s, 'home-P3', { pos: v(0, 25) }))).toBeNull();
  });
});

describe('diveClip', () => {
  it('thủ môn lao nhanh sang ngang khi bóng tự do sau cú sút đối phương → bay người đúng phía', () => {
    const s0 = {
      ...base(),
      ballOwnerId: null,
      lastShot: { team: 'home' as const, tick: 0 },
      ball: { ...base().ball, z: 1 },
    };
    const gk = { ...player(s0, 'away-GK'), facing: v(-1, 0) };
    // Mặt −x: trái nhân vật là +y sim.
    expect(diveClip({ ...gk, vel: v(0, 6) }, s0)).toBe('gk_dive_left');
    expect(diveClip({ ...gk, vel: v(0, -6) }, s0)).toBe('gk_dive_right');
    expect(diveClip({ ...gk, vel: v(0, 1) }, s0)).toBeNull();
    expect(diveClip({ ...gk, vel: v(0, 6) }, { ...s0, lastShot: null })).toBeNull();
    // Bóng sệt: đổ người sát cỏ thay vì bay người.
    const low = { ...s0, ball: { ...s0.ball, z: 0.1 } };
    expect(diveClip({ ...gk, vel: v(0, 6) }, low)).toBe('gk_block_left');
    expect(diveClip({ ...gk, vel: v(0, -6) }, low)).toBe('gk_block_right');
  });
});

describe('animationEvents', () => {
  const ME = 'home-P3';
  const owning = (s: MatchState) => ({ ...s, ballOwnerId: ME, ownerSinceTick: s.tick });
  const kicked = (s: MatchState, over: Partial<MatchState> = {}): MatchState => ({
    ...s,
    tick: s.tick + 1,
    ballOwnerId: null,
    kickLock: { playerId: ME, untilTick: s.tick + 13 },
    ...over,
  });

  it('vừa rời bóng do chuyền → pass; do sút → shot', () => {
    const prev = owning(base());
    expect(animationEvents(prev, kicked(prev))).toEqual([{ playerId: ME, clip: 'pass' }]);
    const shot = kicked(prev, { lastShot: { team: 'home', tick: prev.tick + 1 } });
    expect(animationEvents(prev, shot)).toEqual([{ playerId: ME, clip: 'shot' }]);
  });

  it('bóng lệch bên trái đường đá → bản chân trái (_l), bên phải → chân phải', () => {
    const prev = withPlayer(
      { ...owning(base()), ball: { ...base().ball, pos: v(0.5, 0), z: 0 } },
      ME,
      { pos: v(0, 0), facing: v(1, 0), foot: 'right' },
    );
    const at = (vel: { x: number; y: number }) =>
      animationEvents(prev, kicked(prev, { ball: { ...prev.ball, vel } }))[0]?.clip;
    // Bên phải hướng d là (−d.y, d.x): đá chéo (1, 1) thì bóng nằm bên trái đường đá.
    expect(at(v(1, 1))).toBe('pass_l');
    expect(at(v(1, -1))).toBe('pass');
  });

  it('thủ môn thuận trái phát bóng bằng bản chân trái', () => {
    const GK = 'home-GK';
    const prev = withPlayer({ ...base(), ballOwnerId: GK }, GK, { foot: 'left' });
    const curr: MatchState = {
      ...prev,
      tick: prev.tick + 1,
      windup: {
        playerId: GK,
        releaseTick: prev.tick + 31,
        style: 'kick',
        kick: { type: 'assisted', kind: 'ground', dir: v(1, 0), power: 0 },
      },
    };
    expect(animationEvents(prev, curr)).toEqual([{ playerId: GK, clip: 'gk_kick_l' }]);
  });

  it('chạm bóng bổng: sim đánh dấu móc bóng → bicycle, đánh đầu → header theo độ cao', () => {
    const prev = { ...base(), ballOwnerId: null, ball: { ...base().ball, z: 1.4 } };
    const touch = (t: 'scissor' | 'header') =>
      kicked(prev, {
        lastShot: { team: 'home', tick: prev.tick + 1 },
        kickLock: { playerId: ME, untilTick: prev.tick + 13, touch: t },
      });
    expect(animationEvents(prev, touch('scissor'))[0]?.clip).toMatch(/^bicycle/);
    expect(animationEvents(prev, touch('header'))[0]?.clip).toBe('header');
    const at = (z: number) => ({ ...prev, ball: { ...prev.ball, z } });
    expect(animationEvents(at(1.1), touch('header'))[0]?.clip).toBe('header_dive');
    expect(animationEvents(at(2), touch('header'))[0]?.clip).toBe('header_jump');
  });

  it('bóng cao ngang đầu lúc chạm → header', () => {
    const prev = { ...owning(base()), ball: { ...base().ball, z: 1.5 } };
    expect(animationEvents(prev, kicked(prev))[0]?.clip).toBe('header');
  });

  it('cú sút / chuyền chọn động tác theo bóng rời chân', () => {
    const prev = owning(base());
    const ball = (over: object) => ({ ...prev.ball, z: 0, vz: 0, vel: v(10, 0), ...over });
    const clip = (over: object, shot = false, from = prev) =>
      animationEvents(
        from,
        kicked(from, {
          ball: ball(over),
          ...(shot ? { lastShot: { team: 'home' as const, tick: prev.tick + 1 } } : {}),
        }),
      )[0]?.clip;
    expect(clip({ vel: v(26, 0) }, true)).toMatch(/^shot_power/);
    expect(clip({ vel: v(18, 0) }, true)).toMatch(/^shot(_l)?$/);
    expect(clip({ vel: v(18, 0), spin: { side: 0.6, top: 0 } }, true)).toMatch(/^shot_finesse/);
    const high = { ...prev, ball: { ...prev.ball, z: 0.8 } };
    expect(clip({ vel: v(20, 0) }, true, high)).toMatch(/^volley/);
    expect(clip({ vz: 6 })).toMatch(/^pass_long/);
    const { facing } = prev.players.find((p) => p.id === ME)!;
    expect(clip({ vel: v(-facing.x * 8, -facing.y * 8) })).toMatch(/^backheel/);
    expect(clip({ vel: v(facing.x * 8, facing.y * 8) })).toMatch(/^pass(_l)?$/);
  });

  it('thực hiện ném biên / phạt đền dùng động tác riêng', () => {
    const s = base();
    const restart = (type: 'throw_in' | 'penalty'): MatchState => ({
      ...s,
      phase: 'dead_ball',
      restart: { type, team: 'home', spot: v(0, 0), takerId: ME, startTick: 0, readyTick: 0 },
    });
    const after = (prev: MatchState, over: Partial<MatchState> = {}) =>
      kicked(prev, { phase: 'play', restart: null, ...over });
    expect(animationEvents(restart('throw_in'), after(restart('throw_in')))[0]?.clip).toBe(
      'throw_in',
    );
    const pen = restart('penalty');
    const penShot = after(pen, { lastShot: { team: 'home', tick: pen.tick + 1 } });
    expect(animationEvents(pen, penShot)[0]?.clip).toBe('penalty');
  });

  it('thủ môn lấy đà: phát clip ném/phát bóng lúc bắt đầu, lúc nhả bóng không phát lại', () => {
    const GK = 'home-GK';
    const prev = { ...base(), ballOwnerId: GK };
    const windup = (style: 'throw' | 'kick'): MatchState => ({
      ...prev,
      tick: prev.tick + 1,
      windup: {
        playerId: GK,
        releaseTick: prev.tick + 31,
        style,
        kick: { type: 'assisted', kind: 'ground', dir: v(1, 0), power: 0 },
      },
    });
    expect(animationEvents(prev, windup('throw'))).toEqual([{ playerId: GK, clip: 'gk_throw' }]);
    expect(animationEvents(prev, windup('kick'))).toEqual([{ playerId: GK, clip: 'gk_kick' }]);
    const holding = windup('throw');
    expect(animationEvents(holding, { ...holding, tick: holding.tick + 1 })).toEqual([]);
    const released: MatchState = {
      ...holding,
      tick: holding.tick + 30,
      windup: null,
      ballOwnerId: null,
      kickLock: { playerId: GK, untilTick: holding.tick + 42 },
    };
    expect(animationEvents(holding, released)).toEqual([]);
  });

  const tackled = (
    prev: MatchState,
    over: Partial<NonNullable<MatchState['lastTackle']>>,
  ): MatchState => ({
    ...prev,
    tick: prev.tick + 1,
    lastTackle: {
      tick: prev.tick + 1,
      tacklerId: ME,
      victimId: null,
      outcome: 'miss',
      victimReaction: null,
      ...over,
    },
  });

  it('xoạc hụt → tackle', () => {
    const prev = base();
    expect(animationEvents(prev, tackled(prev, {}))).toEqual([{ playerId: ME, clip: 'tackle' }]);
  });

  it('xoạc trúng bóng → người xoạc tackle, người bị xoạc trip (ngã) hoặc stumble (vấp)', () => {
    const prev = base();
    const won = (victimReaction: 'fall' | 'stumble') =>
      animationEvents(prev, tackled(prev, { outcome: 'won', victimId: 'away-P4', victimReaction }));
    expect(won('fall')).toEqual([
      { playerId: ME, clip: 'tackle' },
      { playerId: 'away-P4', clip: 'trip' },
    ]);
    expect(won('stumble')[1]).toEqual({ playerId: 'away-P4', clip: 'stumble' });
  });

  it('cú xoạc cũ (đã báo ở tick trước) không phát lại', () => {
    const prev = tackled(base(), {});
    expect(animationEvents(prev, { ...prev, tick: prev.tick + 1 })).toEqual([]);
  });

  it('xoạc phạm lỗi → người xoạc tackle, người bị xoạc trip, mỗi người một lần', () => {
    const prev = { ...base(), ballOwnerId: 'away-P4' };
    const curr: MatchState = {
      ...tackled(prev, { outcome: 'foul', victimId: 'away-P4' }),
      phase: 'dead_ball',
      ballOwnerId: null,
      restart: {
        type: 'free_kick',
        team: 'away',
        spot: v(0, 0),
        takerId: 'away-P4',
        startTick: 1,
        readyTick: 1,
      },
    };
    expect(animationEvents(prev, curr)).toEqual([
      { playerId: ME, clip: 'tackle' },
      { playerId: 'away-P4', clip: 'trip' },
    ]);
  });

  it('bị phạm lỗi (đang dẫn bóng thì thành đá phạt cho đội mình) → trip', () => {
    const prev = owning(base());
    const curr: MatchState = {
      ...prev,
      tick: prev.tick + 1,
      phase: 'dead_ball',
      ballOwnerId: null,
      restart: {
        type: 'free_kick',
        team: 'home',
        spot: v(0, 0),
        takerId: ME,
        startTick: 1,
        readyTick: 1,
      },
    };
    expect(animationEvents(prev, curr)).toEqual([{ playerId: ME, clip: 'trip' }]);
  });

  it('tắc đứng bắt đầu ra chân → người tắc phát động tác đá chân một lần (F1)', () => {
    const prev = base();
    const started: MatchState = {
      ...prev,
      tick: prev.tick + 1,
      standTackle: { [ME]: { startTick: prev.tick + 1, dir: v(1, 0) } },
    };
    const events = animationEvents(prev, started);
    expect(events).toHaveLength(1);
    expect(events[0]!.playerId).toBe(ME);
    expect(['poke', 'poke_l']).toContain(events[0]!.clip);
    // Các tick sau (vẫn đang ra chân) không phát lại.
    expect(animationEvents(started, { ...started, tick: started.tick + 1 })).toEqual([]);
  });

  it('tắc đứng phạm lỗi: quãng dừng bắt đầu thì người bị phạm lỗi ngã (trip), không phát lại khi hết quãng dừng', () => {
    const prev = owning(base());
    const pause: MatchState = {
      ...prev,
      tick: prev.tick + 1,
      deadPause: {
        endTick: prev.tick + 60,
        plan: { type: 'free_kick', team: 'home', spot: v(0, 0) },
      },
    };
    expect(animationEvents(prev, pause)).toEqual([{ playerId: ME, clip: 'trip' }]);
    const after: MatchState = {
      ...pause,
      tick: pause.tick + 60,
      deadPause: null,
      phase: 'dead_ball',
      ballOwnerId: null,
      restart: {
        type: 'free_kick',
        team: 'home',
        spot: v(0, 0),
        takerId: ME,
        startTick: 1,
        readyTick: 1,
      },
    };
    expect(animationEvents(pause, after)).toEqual([]);
  });

  it('thủ môn bắt được cú sút → clip theo độ cao bóng', () => {
    for (const [z, clip] of [
      [0.1, 'gk_scoop'],
      [0.8, 'gk_catch_low'],
      [1.3, 'gk_catch'],
      [2.1, 'gk_catch_high'],
    ] as const) {
      const prev = {
        ...base(),
        ballOwnerId: null,
        lastShot: { team: 'home' as const, tick: 0 },
        ball: { ...base().ball, z },
      };
      const curr = { ...prev, tick: prev.tick + 1, ballOwnerId: 'away-GK' };
      expect(animationEvents(prev, curr)).toEqual([{ playerId: 'away-GK', clip }]);
    }
  });

  it('thủng lưới bóng cao gần thủ môn → với hụt; bóng sệt hoặc ở xa → không', () => {
    const gk = player(base(), 'away-GK');
    const at = (z: number, dy: number) => {
      const prev = { ...base(), ball: { ...base().ball, pos: v(gk.pos.x, gk.pos.y + dy), z } };
      const curr = { ...prev, tick: prev.tick + 1, score: { home: 1, away: 0 } };
      return animationEvents(prev, curr);
    };
    expect(at(2, 1)).toEqual([{ playerId: 'away-GK', clip: 'gk_miss' }]);
    expect(at(0.2, 1)).toEqual([]);
    expect(at(2, 5)).toEqual([]);
  });

  describe('thủ môn đẩy bóng ra', () => {
    const shotAt = (ballY: number): [MatchState, MatchState] => {
      const gk = player(base(), 'away-GK');
      const prev: MatchState = {
        ...base(),
        ballOwnerId: null,
        lastShot: { team: 'home', tick: 0 },
        ball: { pos: v(gk.pos.x - 1, gk.pos.y + ballY), vel: v(20, 0), z: 1.2, vz: 0 },
      };
      const curr: MatchState = {
        ...prev,
        tick: prev.tick + 1,
        lastShot: null,
        kickLock: { playerId: 'away-GK', untilTick: prev.tick + 10 },
      };
      return [prev, curr];
    };

    it('bóng đổi hướng → bay người về phía bóng; sát người → đỡ bằng thân', () => {
      const gk = player(base(), 'away-GK');
      const leftY = gk.facing.x > 0 ? -1 : 1; // bên trái thủ môn theo hướng mặt (leftOf = (f.y, −f.x))
      for (const [dy, clip] of [
        [leftY, 'gk_dive_left'],
        [-leftY, 'gk_dive_right'],
        [0, 'gk_catch'],
      ] as const) {
        const [prev, curr] = shotAt(dy);
        const parried = {
          ...curr,
          ball: { ...curr.ball, pos: v(gk.pos.x, gk.pos.y + dy), vel: v(-8, 3) },
        };
        expect(animationEvents(prev, parried)).toEqual([{ playerId: 'away-GK', clip }]);
      }
    });

    it('bị sút qua người (bóng giữ đường bay) → không có động tác', () => {
      const [prev, curr] = shotAt(1);
      expect(animationEvents(prev, curr)).toEqual([]);
    });
  });

  it('không có gì xảy ra → không có sự kiện', () => {
    const s = withPlayer(base(), ME, { vel: v(2, 0) });
    expect(animationEvents(s, { ...s, tick: s.tick + 1 })).toEqual([]);
  });
});

describe('ăn mừng bàn thắng (F17)', () => {
  const scored = (ownGoal: boolean, scorerId: string | null = 'home-P3') => {
    const prev = base();
    const goal = {
      team: 'home',
      scorerId,
      assistId: null,
      ownGoal,
      tick: 1,
      minute: 1,
      addedMinute: 0,
    };
    const curr = { ...prev, tick: 1, stats: { ...prev.stats, goals: [goal] } } as MatchState;
    return animationEvents(prev, curr).filter((e) => e.clip === 'celebrate');
  };

  it('người ghi bàn ăn mừng đúng một lần; phản lưới hoặc không rõ người ghi thì không', () => {
    expect(scored(false)).toEqual([{ playerId: 'home-P3', clip: 'celebrate' }]);
    expect(scored(true)).toEqual([]);
    expect(scored(false, null)).toEqual([]);
    const s = base();
    expect(animationEvents(s, { ...s, tick: 1 }).some((e) => e.clip === 'celebrate')).toBe(false);
  });

  it('cùng thẻ → cùng kiểu; nhiều thẻ thì ra đủ mọi kiểu; thiếu clip thì chọn trong số còn lại', () => {
    const all = () => true;
    expect(celebrateClipFor('seed-a', all)).toBe(celebrateClipFor('seed-a', all));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => celebrateClipFor(`seed-${i}`, all)));
    expect([...seen].sort()).toEqual([...CELEBRATE_CLIPS].sort());
    expect(celebrateClipFor('seed-a', (c) => c === 'celebrate_sky')).toBe('celebrate_sky');
    expect(celebrateClipFor('seed-a', () => false)).toBeNull();
  });
});
