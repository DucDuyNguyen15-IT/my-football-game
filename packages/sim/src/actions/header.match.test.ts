import { describe, expect, it } from 'vitest';
import { balanceSetup } from '../balance';
import { cpuEasyTeam, starterLikeTeam } from '../fixtures/demoTeams';
import { createMatch, step } from '../match';
import { vec2, ZERO } from '../math/vec2';
import { dribbleBall } from '../rules/possession';
import { NO_INPUT, type MatchState } from '../types';

describe('đánh đầu trong trận', () => {
  // Review Fable V1: hai người sát bóng từng đánh đầu qua lại mỗi tick (bóng leo 1,1 → 2,5 m).
  it('không có cú đánh đầu nào trong lúc khoá chạm bóng của cú đánh đầu trước còn hạn', () => {
    let s = createMatch(balanceSetup('easy', 5));
    let rapid = 0;
    let headers = 0;
    while (s.phase !== 'full_time' && s.phase !== 'shootout') {
      const prev = s;
      s = step(s, NO_INPUT);
      const lock = s.kickLock;
      if (
        lock?.touch === 'header' &&
        prev.kickLock !== lock &&
        prev.kickLock?.untilTick !== lock.untilTick
      ) {
        headers++;
        if (prev.kickLock?.touch !== undefined && s.tick < prev.kickLock.untilTick) rapid++;
      }
    }
    expect(headers).toBeGreaterThan(0);
    expect(rapid).toBe(0);
  });

  // Bóng ngang đầu sát người đang điều khiển (giữa sân, mọi người khác ở xa, tắt AI).
  const ME = 'home-P5';
  function scene(): MatchState {
    const s = createMatch({
      home: starterLikeTeam,
      away: cpuEasyTeam,
      seed: 3,
      difficulty: 'easy',
    });
    const players = s.players.map((p, i) =>
      p.id === ME
        ? { ...p, pos: vec2(0, 0), vel: ZERO }
        : { ...p, pos: vec2(-12 + (i % 7) * 4, i < 7 ? -18 : 18), vel: ZERO },
    );
    return {
      ...s,
      phase: 'play',
      ballDead: false,
      restart: null,
      players,
      ballOwnerId: null,
      ball: { pos: vec2(0.3, 0), z: 1.9, vz: 0, vel: vec2(-2, 0) },
      controlledId: { home: ME, away: '' },
      kickLock: null,
      ai: null,
    };
  }

  type In = Partial<typeof NO_INPUT>;
  const run = (s: MatchState, ticks: number, input: (n: number) => In) => {
    for (let n = 0; n < ticks; n++) s = step(s, { ...NO_INPUT, ...input(n) });
    return s;
  };
  const high = (z: number): MatchState => ({
    ...scene(),
    ball: { pos: vec2(0.3, 0), z, vz: 0, vel: vec2(0, 0) },
  });
  /** Tốc độ ngang của bóng ngay sau cú đánh đầu đầu tiên (nạp `hold` tick rồi thả). */
  const headerSpeed = (hold: number) => {
    let s = high(3.2);
    for (let n = 0; n < 60; n++) {
      s = step(s, { ...NO_INPUT, shoot: n < hold });
      if (s.kickLock?.touch === 'header') return Math.hypot(s.ball.vel.x, s.ball.vel.y);
    }
    return null;
  };

  // A1: giữ D khi bóng bổng tới, thả -> đánh đầu khi bóng vào tầm đầu; lực nạp càng lớn càng nhanh.
  it('nạp lực không có bóng, thả lúc bóng bổng vào tầm đầu thì đánh đầu, mạnh hơn khi nạp lâu', () => {
    const s = run(high(3.2), 5, () => ({ shoot: true }));
    expect(s.shotChargeTicks.home).toBe(5);
    const weak = headerSpeed(8);
    const strong = headerSpeed(20);
    expect(weak).not.toBeNull();
    expect(strong).not.toBeNull();
    expect(strong!).toBeGreaterThan(weak! * 1.1);
  });

  // A2: thả khi bóng thấp trong tầm -> sút một chạm về khung thành.
  it('thả D khi bóng thấp trong tầm thì sút một chạm về khung thành', () => {
    let s: MatchState = {
      ...scene(),
      ball: { pos: vec2(1.5, 0), z: 0, vz: 0, vel: vec2(-4, 0) },
      passReceiver: { home: { playerId: ME, untilTick: 999 } as never, away: null },
    };
    const shotsBefore = s.shots.home;
    let shot = false;
    for (let n = 0; n < 40 && !shot; n++) {
      s = step(s, { ...NO_INPUT, shoot: n < 4 });
      shot = s.lastShot?.team === 'home';
    }
    expect(shot).toBe(true);
    expect(s.shots.home).toBe(shotsBefore + 1);
    expect(s.ball.vel.x).toBeGreaterThan(5);
    expect(s.ballOwnerId).toBeNull();
  });

  // A3: không giữ D thì không đánh đầu, bóng rơi xuống và được bắt bằng chân.
  it('không nạp lực thì không đánh đầu, bóng rơi xuống chân và được bắt', () => {
    let s = high(1.9);
    for (let n = 0; n < 90; n++) {
      s = step(s, NO_INPUT);
      expect(s.kickLock?.touch).toBeUndefined();
    }
    expect(s.ballOwnerId).toBe(ME);
  });

  // A4: lệnh chờ hết hạn thì huỷ, sau đó bóng rơi xuống vẫn được bắt.
  it('lệnh chờ hết hạn thì huỷ', () => {
    let s = high(8);
    s = run(s, 2, (n) => ({ shoot: n < 1 }));
    expect(s.aerialPending.home).not.toBeNull();
    s = run(s, 30, () => ({}));
    expect(s.aerialPending.home).toBeNull();
    expect(s.kickLock?.touch).toBeUndefined();
    s = run(s, 120, () => ({}));
    expect(s.ballOwnerId).toBe(ME);
  });

  // B1: đỡ bóng mượt: bóng không nhảy > 0.3 m mỗi tick, tới điểm dẫn bóng sau 9 tick.
  it('đỡ bóng: bóng nội suy mượt, tới điểm dẫn bóng sau 9 tick', () => {
    let s: MatchState = {
      ...scene(),
      ball: { pos: vec2(0.6, 0.2), z: 0.7, vz: 0, vel: vec2(0, 0) },
    };
    let start = -1;
    let prev = s.ball.pos;
    for (let n = 0; n < 30; n++) {
      s = step(s, NO_INPUT);
      if (start < 0 && s.firstTouch) start = s.firstTouch.startTick;
      if (start >= 0) {
        expect(Math.hypot(s.ball.pos.x - prev.x, s.ball.pos.y - prev.y)).toBeLessThan(0.3);
        expect(s.ballOwnerId).toBe(ME);
        if (s.tick === start + 9) {
          const me = s.players.find((p) => p.id === ME)!;
          const spot = dribbleBall(me).pos;
          expect(Math.hypot(s.ball.pos.x - spot.x, s.ball.pos.y - spot.y)).toBeLessThan(1e-9);
          expect(s.ball.z).toBe(0);
          expect(s.firstTouch).toBeNull();
        }
      }
      prev = s.ball.pos;
    }
    expect(start).toBeGreaterThanOrEqual(0);
  });

  // F6: đội máy không có lý do đánh đầu (giữa sân, không đồng đội phía trước) thì đỡ bóng cao ngang ngực.
  it('máy không có lý do đánh đầu thì đỡ bóng cao ngang ngực, có động tác', () => {
    const base = high(1.45);
    let s: MatchState = { ...base, humans: [], controlledId: { home: '', away: '' } };
    s = step(s, NO_INPUT);
    expect(s.kickLock?.touch).toBeUndefined();
    expect(s.ballOwnerId).toBe(ME);
    expect(s.firstTouch!.height).toBeGreaterThan(1);
  });

  // Lỗi playtest: đồng đội máy của đội người chơi tự đánh đầu dù người chơi không bấm D.
  it('đội có người chơi: đồng đội máy gần bóng bổng không tự đánh đầu', () => {
    for (const z of [1.2, 1.9, 2.4]) {
      for (const team of ['home', 'away'] as const) {
        const mate = `${team}-P6`;
        let s = high(z);
        s = {
          ...s,
          players: s.players.map((p) =>
            p.id === mate
              ? { ...p, pos: vec2(0.3, 0.1), vel: ZERO }
              : p.id === ME
                ? { ...p, pos: vec2(10, 10) }
                : p,
          ),
          controlledId: { home: ME, away: '' },
        };
        if (team === 'away')
          s = { ...s, humans: ['home', 'away'], controlledId: { home: ME, away: 'away-P5' } };
        for (let n = 0; n < 60; n++) {
          s = step(s, NO_INPUT);
          expect(s.kickLock?.touch).toBeUndefined();
        }
      }
    }
  });
});
