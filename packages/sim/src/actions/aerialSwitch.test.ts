import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from '../fixtures/demoTeams';
import { aerialLanding, createMatch, step } from '../match';
import { vec2, ZERO } from '../math/vec2';
import { NO_INPUT, type MatchState } from '../types';

describe('tự đổi người đón bóng bổng', () => {
  const FAR = 'home-P5';
  const NEAR = 'home-P6';
  function scene(): MatchState {
    const s = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, seed: 3, difficulty: 'easy' });
    const players = s.players.map((p, i) => ({
      ...p,
      vel: ZERO,
      pos:
        p.id === FAR
          ? vec2(-20, 0)
          : p.id === NEAR
            ? vec2(14, 2)
            : vec2(-30, -25 + i * 2.5),
    }));
    return {
      ...s,
      phase: 'play',
      ballDead: false,
      restart: null,
      players,
      ballOwnerId: null,
      ball: { pos: vec2(-5, 0), z: 0.2, vz: 9, vel: vec2(13, 0) },
      controlledId: { home: FAR, away: '' },
      kickLock: null,
      passReceiver: { home: null, away: null },
      ai: null,
    };
  }

  it('dự đoán được điểm rơi bóng bổng', () => {
    const land = aerialLanding(scene().ball);
    expect(land).not.toBeNull();
    expect(land!.x).toBeGreaterThan(10);
  });

  it('bóng bổng bay tới: đổi sang người gần điểm rơi, chỉ một lần', () => {
    let s = step(scene(), NO_INPUT);
    expect(s.controlledId.home).toBe(NEAR);
    s = { ...s, controlledId: { home: FAR, away: '' } };
    s = step(s, NO_INPUT);
    expect(s.controlledId.home).toBe(FAR);
  });

  it('đang nạp lực D thì không đổi', () => {
    const held = step(scene(), { ...NO_INPUT, shoot: true });
    expect(held.controlledId.home).toBe(FAR);
  });
});
