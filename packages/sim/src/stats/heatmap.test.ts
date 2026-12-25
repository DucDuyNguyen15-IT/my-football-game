import { describe, expect, it } from 'vitest';
import { starterLikeTeam, cpuEasyTeam } from '../fixtures/demoTeams';
import { createMatch } from '../match';
import type { MatchState } from '../types';
import { HEAT_ROWS, HEAT_SAMPLE_TICKS, trackStats } from './matchStats';

/** State đang đá, đúng tick lấy mẫu; mọi cầu thủ home đứng ở (20, 12), away ở (−29, −19). */
function playing(over: Partial<MatchState> = {}): MatchState {
  const s = createMatch({ seed: 1, home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy' });
  return {
    ...s,
    phase: 'play',
    tick: HEAT_SAMPLE_TICKS,
    players: s.players.map((p) => ({
      ...p,
      pos: p.team === 'home' ? { x: 20, y: 12 } : { x: -29, y: -19 },
    })),
    ...over,
  };
}

const heatOf = (s: MatchState) => trackStats(s, s).heat;
const used = (cells: number[]) => cells.flatMap((n, i) => (n ? [[i, n]] : []));
const outfield = (s: MatchState, team: 'home' | 'away') =>
  s.players.filter((p) => p.team === team && p.position !== 'GK').length;

describe('bản đồ nhiệt', () => {
  it('gom đúng ô theo chiều tấn công, bỏ thủ môn', () => {
    const s = playing();
    const h = heatOf(s);
    // home: x = 20 → col 10, y = 12 → row 6. away tấn công −x: (29, 19) → col 11, row 7.
    expect(used(h.home)).toEqual([[10 * HEAT_ROWS + 6, outfield(s, 'home')]]);
    expect(used(h.away)).toEqual([[11 * HEAT_ROWS + 7, outfield(s, 'away')]]);
  });

  it('hiệp 2 đổi sân: lật toạ độ để vẫn tấn công về +x', () => {
    // home đứng (20, 12) nhưng giờ tấn công −x → (−20, −12) → col 2, row 1.
    expect(used(heatOf(playing({ half: 2 })).home)[0]![0]).toBe(2 * HEAT_ROWS + 1);
  });

  it('chỉ gom khi đang đá và đúng tick lấy mẫu, không sửa lưới cũ', () => {
    for (const over of [
      { phase: 'dead_ball' as const },
      { tick: HEAT_SAMPLE_TICKS + 1 },
      { deadPause: { endTick: 99, plan: {} as never } },
    ]) {
      const s = playing(over);
      expect(heatOf(s)).toBe(s.stats.heat);
    }
    const s = playing();
    heatOf(s);
    expect(used(s.stats.heat.home)).toEqual([]);
  });
});
