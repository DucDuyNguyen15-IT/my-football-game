import { describe, expect, it } from 'vitest';
import {
  cpuEasyTeam,
  createMatch,
  starterLikeTeam,
  type MatchState,
  type TeamSide,
} from '@pitch/sim';
import {
  ESTIMATED_FRAME_BYTES,
  HIGHLIGHT_AFTER_TICKS,
  HIGHLIGHT_BEFORE_TICKS,
  HighlightRecorder,
  MAX_HIGHLIGHTS,
  MAX_HIGHLIGHT_BYTES,
  MAX_HIGHLIGHT_FRAMES,
  stripStateForHighlight,
} from './highlights';

const base = createMatch({
  home: starterLikeTeam,
  away: cpuEasyTeam,
  difficulty: 'easy',
  seed: 7,
});

const frameAt = (tick: number, over: Partial<MatchState> = {}): MatchState => ({
  ...base,
  phase: 'play',
  tick,
  ...over,
});

function feedSilent(rec: HighlightRecorder, start: number, count: number): number {
  let prev = frameAt(start);
  for (let i = 1; i <= count; i++) {
    const curr = frameAt(start + i);
    rec.record(prev, curr);
    prev = curr;
  }
  return start + count;
}

function pushShotOnTarget(rec: HighlightRecorder, tick: number, team: TeamSide = 'home') {
  const prev = frameAt(tick - 1, {
    ballOwnerId: `${team}-P5`,
    stats: {
      ...base.stats,
      shotsOnTarget: { home: 0, away: 0 },
    },
  });
  const curr = frameAt(tick, {
    ballOwnerId: null,
    kickLock: { playerId: `${team}-P5`, untilTick: tick + 15 },
    stats: {
      ...base.stats,
      shotsOnTarget: { home: team === 'home' ? 1 : 0, away: team === 'away' ? 1 : 0 },
    },
  });
  rec.record(prev, curr);
  return curr;
}

function pushGoal(
  rec: HighlightRecorder,
  tick: number,
  team: TeamSide = 'home',
  ownGoal = false,
  scorerId = ownGoal ? 'away-P1' : `${team}-P5`,
) {
  const prev = frameAt(tick - 1, {
    score: { home: 0, away: 0 },
    ball: { ...base.ball, pos: { x: team === 'home' ? 29.8 : -29.8, y: 0 }, z: 0.5 },
  });
  const curr = frameAt(tick, {
    score: { home: team === 'home' ? 1 : 0, away: team === 'away' ? 1 : 0 },
    ball: { ...base.ball, pos: { x: team === 'home' ? 30.2 : -30.2, y: 0 }, z: 0.5 },
    stats: {
      ...base.stats,
      goals: [
        {
          team,
          scorerId,
          assistId: null,
          ownGoal,
          tick,
          minute: 12,
          addedMinute: 0,
        },
      ],
    },
  });
  rec.record(prev, curr);
  return curr;
}

function pushCatchSave(rec: HighlightRecorder, tick: number, gkTeam: TeamSide = 'away') {
  const shooterTeam: TeamSide = gkTeam === 'away' ? 'home' : 'away';
  const gkId = `${gkTeam}-GK`;
  const prev = frameAt(tick - 1, {
    ballOwnerId: null,
    lastShot: { team: shooterTeam, tick: tick - 10 },
  });
  const curr = frameAt(tick, {
    ballOwnerId: gkId,
    lastShot: null,
  });
  rec.record(prev, curr);
  return curr;
}

function pushParrySave(rec: HighlightRecorder, tick: number, gkTeam: TeamSide = 'away') {
  const shooterTeam: TeamSide = gkTeam === 'away' ? 'home' : 'away';
  const gkId = `${gkTeam}-GK`;
  const prev = frameAt(tick - 1, {
    ballOwnerId: null,
    ball: { ...base.ball, vel: { x: 20, y: 0 } },
    lastShot: { team: shooterTeam, tick: tick - 8 },
  });
  const curr = frameAt(tick, {
    ballOwnerId: null,
    ball: { ...base.ball, vel: { x: -8, y: 12 } },
    lastShot: null,
    kickLock: { playerId: gkId, untilTick: tick + 12 },
  });
  rec.record(prev, curr);
  return curr;
}

describe('HighlightRecorder (F16)', () => {
  it('ghi nhận bàn thắng (thường & phản lưới), cứu thua (bắt dính & đẩy bóng), sút trúng đích', () => {
    const rec = new HighlightRecorder();
    let t = feedSilent(rec, 0, 20);
    pushGoal(rec, ++t, 'home', false, 'home-P5');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 200);
    pushGoal(rec, ++t, 'away', true, 'home-P1');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 200);
    pushCatchSave(rec, ++t, 'away');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 200);
    pushParrySave(rec, ++t, 'home');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 200);
    pushShotOnTarget(rec, ++t, 'home');
    feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 10);

    const clips = rec.snapshot();
    expect(clips.map((c) => c.kind)).toEqual([
      'goal',
      'goal',
      'save',
      'save',
      'shot_on_target',
    ]);
    expect(clips[0]!.goalIndex).toBeGreaterThanOrEqual(0);
    expect(clips[1]!.ownGoal).toBe(true);
    expect(clips[2]!.playerId).toBe('away-GK');
    expect(clips[3]!.playerId).toBe('home-GK');
    expect(clips[4]!.goalIndex).toBe(-1);
  });

  it('nâng cấp cú sút trúng đích → bàn thắng hoặc cứu thua trong cửa sổ gộp, không trùng pha', () => {
    const rec = new HighlightRecorder();
    let t = feedSilent(rec, 0, 30);
    pushShotOnTarget(rec, ++t, 'home');
    t = feedSilent(rec, t, 15);
    pushGoal(rec, ++t, 'home');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 250);

    pushShotOnTarget(rec, ++t, 'away');
    t = feedSilent(rec, t, 20);
    pushCatchSave(rec, ++t, 'home');
    feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 10);

    const clips = rec.snapshot();
    expect(clips.map((c) => c.kind)).toEqual(['goal', 'save']);
  });

  it('giữ đúng trần số pha, trần số khung, trần byte; bàn thắng không bị sút trúng đích đẩy ra', () => {
    const rec = new HighlightRecorder();
    let t = feedSilent(rec, 0, HIGHLIGHT_BEFORE_TICKS + 5);
    pushGoal(rec, ++t, 'home');
    t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 220);

    for (let i = 0; i < MAX_HIGHLIGHTS + 6; i++) {
      pushShotOnTarget(rec, ++t, i % 2 === 0 ? 'home' : 'away');
      t = feedSilent(rec, t, HIGHLIGHT_AFTER_TICKS + 220);
    }

    const clips = rec.snapshot();
    expect(clips.length).toBeLessThanOrEqual(MAX_HIGHLIGHTS);
    expect(rec.frameCount()).toBeLessThanOrEqual(MAX_HIGHLIGHT_FRAMES);
    expect(rec.estimatedBytes()).toBeLessThanOrEqual(MAX_HIGHLIGHT_BYTES);
    expect(rec.estimatedBytes()).toBe(rec.frameCount() * ESTIMATED_FRAME_BYTES);
    expect(clips.some((c) => c.kind === 'goal')).toBe(true);
  });

  it('bỏ trường ai khỏi khung đã lưu; clear() giải phóng hết và vào/ra 20 trận không rò', () => {
    const slim = stripStateForHighlight(frameAt(5));
    expect(slim.ai).toBeNull();

    const rec = new HighlightRecorder();
    for (let match = 0; match < 20; match++) {
      const t = feedSilent(rec, 0, 10);
      pushGoal(rec, t + 1, 'home');
      rec.flush();
      expect(rec.snapshot().length).toBe(1);
      rec.clear();
      expect(rec.snapshot()).toEqual([]);
      expect(rec.frameCount()).toBe(0);
      expect(rec.estimatedBytes()).toBe(0);
    }
  });

  it('tick nhảy cóc (catchup PvP) không ghép nhầm khung đứt quãng', () => {
    const rec = new HighlightRecorder();
    const t = feedSilent(rec, 0, 10);
    pushGoal(rec, t + 1, 'home');
    // Nhảy từ t+1 lên t+500 → bỏ clip đang quay dở.
    rec.record(frameAt(t + 1), frameAt(t + 500));
    expect(rec.flush()).toEqual([]);
  });
});
