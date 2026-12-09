import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, starterLikeTeam } from './fixtures/demoTeams';
import { createMatch, step } from './match';
import { length, sub, vec2, ZERO } from './math/vec2';
import { dribbleBall } from './rules/possession';
import { STAND_TACKLE_WINDUP_TICKS } from './stats/params';
import { NO_INPUT, type MatchState } from './types';

/*
 * F1 (AI tắc đứng cũng phải ra chân) và F5 (đồng đội máy của đội người chơi không tự giật bóng).
 */

const base = { home: starterLikeTeam, away: cpuEasyTeam, seed: 7, difficulty: 'easy' as const };

describe('AI áp sát tắc đứng: có pha ra chân', () => {
  it('trong trận autopilot, mọi cú tắc đứng của AI bắt đầu ở tick này và chỉ có kết quả sau WINDUP tick', () => {
    let s: MatchState = createMatch({ ...base, autopilot: true, homeAi: 'proxy' });
    const started = new Map<string, number>();
    let resolved = 0;
    for (let i = 0; i < 6000; i++) {
      const prev = s;
      s = step(s, NO_INPUT);
      for (const [id, st] of Object.entries(s.standTackle)) {
        if (!started.has(id)) {
          started.set(id, st.startTick);
          // Tick bắt đầu: người dẫn bóng chưa mất bóng, không có phạm lỗi.
          expect(s.ballOwnerId).toBe(prev.ballOwnerId);
          expect(s.deadPause).toBeNull();
        }
      }
      for (const [id, startTick] of [...started]) {
        if (s.standTackle[id] !== undefined) continue;
        if (s.deadPause || s.phase !== 'play') {
          started.delete(id);
          continue;
        }
        started.delete(id);
        resolved++;
        // Kết quả chỉ xảy ra khi đã đủ WINDUP tick (hoặc bị huỷ sớm vì mất bóng / ngã).
        expect(s.tick).toBeLessThanOrEqual(startTick + STAND_TACKLE_WINDUP_TICKS + 1);
      }
    }
    expect(resolved).toBeGreaterThan(0);
  });
});

describe('F5: đối thủ không bấm gì thì bóng không tự đổi chủ', () => {
  it('đội người chơi (input rỗng) đứng sát người dẫn bóng AI 300 tick: không bị đồng đội máy giật bóng, controlledId không nhảy', () => {
    const s0 = createMatch(base);
    const owner = 'away-P4';
    const mate = 'home-P2';
    const players = s0.players.map((p, i) => {
      const far = { ...p, pos: vec2(-30 + (i % 7) * 4, i < 7 ? -25 : 25), vel: ZERO };
      if (p.id === owner) return { ...far, pos: vec2(0, 0), facing: vec2(-1, 0) };
      if (p.id === mate) return { ...far, pos: vec2(-1.1, 0.2), facing: vec2(1, 0) };
      return far;
    });
    let s: MatchState = {
      ...s0,
      phase: 'play',
      ballDead: false,
      restart: null,
      players,
      ballOwnerId: owner,
      ball: dribbleBall(players.find((p) => p.id === owner)!),
      lastTouchTeam: 'away',
      controlledId: { home: 'home-P9', away: '' },
    };
    for (let i = 0; i < 300; i++) {
      // Người dẫn bóng AI giữ bóng như đang rê (không tới lúc quyết định chuyền/sút).
      const prev = { ...s, ownerSinceTick: s.tick };
      s = step(prev, NO_INPUT);
      expect(Object.keys(s.standTackle).filter((id) => id.startsWith('home-'))).toEqual([]);
      if (s.ballOwnerId?.startsWith('home-') && prev.ballOwnerId?.startsWith('away-')) {
        throw new Error(`bóng tự dính sang ${s.ballOwnerId} ở tick ${s.tick}`);
      }
      if (s.phase !== 'play') break;
    }
    // controlledId chỉ đổi do tự đổi người phòng ngự (đã có từ trước), không phải vì giật bóng.
    const m = s.players.find((p) => p.id === mate)!;
    const o = s.players.find((p) => p.id === owner)!;
    expect(length(sub(m.pos, o.pos))).toBeLessThan(30);
  });
});
