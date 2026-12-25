import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cpuEasyTeam,
  createMatch,
  starterLikeTeam,
  type MatchState,
  type PlayerState,
} from '@pitch/sim';
import type { AnimEvent } from '../../game/render/animation';
import {
  COMMENTARY_LINES,
  COMMENTARY_PRIORITY,
  CommentarySelector,
  detectCommentaryEvents,
  formatCommentarySubject,
  type CommentaryCategory,
} from './commentary';
import {
  createCommentaryAudioPlayer,
  type AudioElementLike,
  type AudioHostLike,
} from './commentaryAudio';
import {
  COMMENTARY_STORAGE_KEY,
  DEFAULT_COMMENTARY_SETTINGS,
  loadCommentarySettings,
  parseCommentarySettings,
  saveCommentarySettings,
} from './commentarySettings';

const REQUIRED_CATEGORIES: readonly CommentaryCategory[] = [
  'kickoff',
  'goal',
  'save',
  'miss',
  'foul',
  'yellow_card',
  'red_card',
  'penalty',
  'sub',
  'half_time',
  'full_time',
];

const baseMatch = (): MatchState =>
  createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 7 });

const playerOf = (s: MatchState, team: 'home' | 'away', pos?: PlayerState['position']) =>
  s.players.find((p) => p.team === team && (!pos || p.position === pos))!;

describe('commentaryLines.json', () => {
  it('đủ 11 loại, mỗi loại 4–6 câu, id duy nhất và không rỗng', () => {
    expect(Object.keys(COMMENTARY_LINES).sort()).toEqual([...REQUIRED_CATEGORIES].sort());
    const ids = new Set<string>();
    const forbidden =
      /\b(messi|ronaldo|mbappe|haaland|neymar|pele|maradona|fifa|uefa|premier league|la liga|real madrid|barcelona|manchester|arsenal|chelsea|liverpool|bayern|psg|juventus|park hang|quang hai|cong phuong|tuan tai)\b/i;

    for (const cat of REQUIRED_CATEGORIES) {
      const lines = COMMENTARY_LINES[cat];
      expect(lines.length, `${cat} cần 4–6 câu`).toBeGreaterThanOrEqual(4);
      expect(lines.length, `${cat} cần 4–6 câu`).toBeLessThanOrEqual(6);
      for (const line of lines) {
        expect(ids.has(line.id), `trùng id ${line.id}`).toBe(false);
        ids.add(line.id);
        expect(line.vi.trim().length).toBeGreaterThan(0);
        expect(line.en.trim().length).toBeGreaterThan(0);
        expect(line.vi).not.toMatch(forbidden);
        expect(line.en).not.toMatch(forbidden);
        // Phần đọc tiếng Việt không dùng viết tắt/ký hiệu số áo.
        expect(line.vi).not.toMatch(/\b(GK|H1|H2)\b|#/);
      }
    }
  });

  it('file mp3 tiếng Việt khớp danh sách câu và tổng dung lượng <= 3 MB (khi đã tạo)', () => {
    const audioDir = join(process.cwd(), 'apps', 'web', 'public', 'audio', 'commentary', 'vi');
    if (!existsSync(audioDir)) return;
    const files = readdirSync(audioDir).filter((f) => f.endsWith('.mp3'));
    let totalBytes = 0;
    for (const cat of REQUIRED_CATEGORIES) {
      for (const line of COMMENTARY_LINES[cat]) {
        const filePath = join(audioDir, `${line.id}.mp3`);
        expect(existsSync(filePath), `thiếu file âm thanh ${line.id}.mp3`).toBe(true);
        const size = statSync(filePath).size;
        expect(size, `file rỗng ${line.id}.mp3`).toBeGreaterThan(0);
        totalBytes += size;
      }
    }
    expect(files.length).toBe(
      REQUIRED_CATEGORIES.reduce((sum, c) => sum + COMMENTARY_LINES[c].length, 0),
    );
    expect(totalBytes).toBeLessThanOrEqual(3 * 1024 * 1024);
  });
});

describe('detectCommentaryEvents', () => {
  it('phát hiện giao bóng hiệp 1 và hiệp 2', () => {
    const s = baseMatch();
    const h1 = detectCommentaryEvents(s, { ...s, tick: 1, phase: 'play', restart: null }, []);
    expect(h1.map((e) => e.category)).toContain('kickoff');

    const h1End: MatchState = { ...s, tick: 100, half: 1, phase: 'half_time', restart: null };
    const h2Start: MatchState = { ...s, tick: 101, half: 2, phase: 'kickoff' };
    expect(detectCommentaryEvents(h1End, h2Start, []).map((e) => e.category)).toContain('kickoff');
  });

  it('phát hiện bàn thắng thường và bàn luân lưu', () => {
    const s = baseMatch();
    const scorer = playerOf(s, 'home', 'FW');
    const prev: MatchState = { ...s, tick: 20, phase: 'play', restart: null };
    const curr: MatchState = {
      ...prev,
      tick: 21,
      score: { home: 1, away: 0 },
      stats: {
        ...prev.stats,
        goals: [
          {
            team: 'home',
            scorerId: scorer.id,
            assistId: null,
            ownGoal: false,
            tick: 21,
            minute: 10,
            addedMinute: 0,
          },
        ],
      },
    };
    const evs = detectCommentaryEvents(prev, curr, []);
    expect(evs).toEqual([
      expect.objectContaining({ category: 'goal', team: 'home', playerId: scorer.id }),
    ]);

    const soPrev: MatchState = {
      ...s,
      tick: 500,
      phase: 'shootout',
      shootout: { home: [], away: [], first: 'home', kicking: 'home', kickTick: 490 },
    };
    const soCurr: MatchState = {
      ...soPrev,
      tick: 501,
      shootout: { ...soPrev.shootout!, home: [true], kicking: 'away', kickTick: null },
    };
    expect(detectCommentaryEvents(soPrev, soCurr, []).map((e) => e.category)).toContain('goal');
  });

  it('phát hiện cứu thua tái dùng animEvents của renderer', () => {
    const s = baseMatch();
    const awayGk = playerOf(s, 'away', 'GK');
    const prev: MatchState = {
      ...s,
      tick: 30,
      phase: 'play',
      restart: null,
      lastShot: { team: 'home', tick: 25 },
    };
    const curr: MatchState = { ...prev, tick: 31, lastShot: null };
    const anim: AnimEvent[] = [{ playerId: awayGk.id, clip: 'gk_dive_left' }];
    const evs = detectCommentaryEvents(prev, curr, anim);
    expect(evs).toEqual([
      expect.objectContaining({ category: 'save', team: 'away', playerId: awayGk.id }),
    ]);
  });

  it('phát hiện sút hỏng thường, bỏ qua phát bóng của thủ môn, và phát hiện trượt luân lưu', () => {
    const s = baseMatch();
    const shooter = playerOf(s, 'home', 'FW');
    const homeGk = playerOf(s, 'home', 'GK');
    const prev: MatchState = {
      ...s,
      tick: 40,
      phase: 'play',
      restart: null,
      shotInFlight: { team: 'home', tick: 35 },
      stats: {
        ...s.stats,
        lastTouch: { playerId: shooter.id, team: 'home', tick: 35 },
      },
    };
    const curr: MatchState = {
      ...prev,
      tick: 41,
      phase: 'dead_ball',
      ballDead: true,
      shotInFlight: null,
      restart: {
        type: 'goal_kick',
        team: 'away',
        spot: { x: 25, y: 0 },
        takerId: playerOf(s, 'away', 'GK').id,
        startTick: 41,
        readyTick: 70,
      },
    };
    expect(detectCommentaryEvents(prev, curr, [])).toEqual([
      expect.objectContaining({ category: 'miss', team: 'home', playerId: shooter.id }),
    ]);

    // Thủ môn phát bóng đi hết biên không tính là sút hỏng.
    const gkPrev: MatchState = {
      ...prev,
      stats: {
        ...s.stats,
        lastTouch: { playerId: homeGk.id, team: 'home', tick: 35 },
      },
    };
    expect(detectCommentaryEvents(gkPrev, curr, []).some((e) => e.category === 'miss')).toBe(false);

    const soPrev: MatchState = {
      ...s,
      tick: 600,
      phase: 'shootout',
      shootout: { home: [], away: [], first: 'home', kicking: 'home', kickTick: 590 },
    };
    const soCurr: MatchState = {
      ...soPrev,
      tick: 601,
      shootout: { ...soPrev.shootout!, home: [false], kicking: 'away', kickTick: null },
    };
    expect(detectCommentaryEvents(soPrev, soCurr, []).map((e) => e.category)).toContain('miss');
  });

  it('phát hiện phạm lỗi và phạt đền đúng 1 lần (không lặp khi hết deadPause)', () => {
    const s = baseMatch();
    const attacker = playerOf(s, 'home', 'FW');
    const defender = playerOf(s, 'away', 'DF');
    const live: MatchState = {
      ...s,
      tick: 50,
      phase: 'play',
      restart: null,
      ballOwnerId: attacker.id,
    };
    const pause: MatchState = {
      ...live,
      tick: 51,
      deadPause: {
        endTick: 111,
        plan: {
          type: 'free_kick',
          team: 'home',
          spot: { x: 10, y: 0 },
        },
      },
      bookings: [{ playerId: defender.id, team: 'away', card: 'yellow', tick: 51 }],
    };
    const evs1 = detectCommentaryEvents(live, pause, []);
    expect(evs1.map((e) => e.category)).toContain('foul');
    expect(evs1.map((e) => e.category)).toContain('yellow_card');

    // Khi kết thúc deadPause sang dead_ball: không phát lại foul.
    const restart: MatchState = {
      ...pause,
      tick: 111,
      phase: 'dead_ball',
      ballDead: true,
      deadPause: null,
      restart: {
        type: 'free_kick',
        team: 'home',
        spot: { x: 10, y: 0 },
        takerId: attacker.id,
        startTick: 111,
        readyTick: 140,
      },
    };
    expect(detectCommentaryEvents(pause, restart, []).some((e) => e.category === 'foul')).toBe(
      false,
    );

    const penPause: MatchState = {
      ...live,
      tick: 52,
      deadPause: {
        endTick: 112,
        plan: {
          type: 'penalty',
          team: 'home',
          spot: { x: 22, y: 0 },
        },
      },
    };
    expect(detectCommentaryEvents(live, penPause, []).map((e) => e.category)).toContain('penalty');
  });

  it('ưu tiên thẻ đỏ hơn thẻ vàng khi nhận vàng thứ hai cùng tick', () => {
    const s = baseMatch();
    const def = playerOf(s, 'away', 'DF');
    const prev: MatchState = { ...s, tick: 70, phase: 'play', restart: null };
    const curr: MatchState = {
      ...prev,
      tick: 71,
      bookings: [
        { playerId: def.id, team: 'away', card: 'yellow', tick: 71 },
        { playerId: def.id, team: 'away', card: 'red', tick: 71 },
      ],
    };
    expect(detectCommentaryEvents(prev, curr, []).map((e) => e.category)).toEqual(['red_card']);
  });

  it('phát hiện thay người kể cả khi tick không tăng (thay thủ công), hết hiệp và hết trận', () => {
    const s = baseMatch();
    const outP = playerOf(s, 'home', 'MF');
    const subbed: MatchState = {
      ...s,
      substitutions: [{ team: 'home', outId: outP.id, inId: 'home-B1', tick: s.tick }],
    };
    expect(detectCommentaryEvents(s, subbed, [])).toEqual([
      expect.objectContaining({
        category: 'sub',
        team: 'home',
        playerId: 'home-B1',
        outPlayerId: outP.id,
      }),
    ]);

    const play: MatchState = { ...s, tick: 200, phase: 'play', restart: null };
    expect(
      detectCommentaryEvents(play, { ...play, tick: 201, phase: 'half_time' }, []).map(
        (e) => e.category,
      ),
    ).toEqual(['half_time']);
    expect(
      detectCommentaryEvents(play, { ...play, tick: 201, phase: 'full_time' }, []).map(
        (e) => e.category,
      ),
    ).toEqual(['full_time']);
  });
});

describe('CommentarySelector & formatCommentarySubject', () => {
  it('sự kiện nhỏ không chen câu quan trọng; bàn thắng ngắt câu đang đọc', () => {
    const sel = new CommentarySelector(() => 0);
    const foul = sel.consider([{ category: 'foul', tick: 10 }], 1000);
    expect(foul?.event.category).toBe('foul');

    // Sự kiện nhỏ hơn (sub < foul) không chen.
    expect(sel.consider([{ category: 'sub', tick: 11 }], 1500)).toBeNull();
    // Cùng mức ưu tiên cũng không chen.
    expect(sel.consider([{ category: 'foul', tick: 12 }], 1600)).toBeNull();

    // Bàn thắng luôn ngắt.
    const goal = sel.consider([{ category: 'goal', tick: 13 }], 1700);
    expect(goal?.event.category).toBe('goal');
    expect(goal?.interrupt).toBe(true);

    // Sau bàn thắng, thẻ đỏ vẫn không chen được vì priority < goal.
    expect(sel.consider([{ category: 'red_card', tick: 14 }], 2000)).toBeNull();
    expect(COMMENTARY_PRIORITY.goal).toBeGreaterThan(COMMENTARY_PRIORITY.full_time);
  });

  it('cùng tick chọn sự kiện ưu tiên cao nhất và không lặp ngay câu vừa dùng', () => {
    const sel = new CommentarySelector(() => 0);
    const first = sel.consider(
      [
        { category: 'foul', tick: 1 },
        { category: 'yellow_card', tick: 1 },
      ],
      0,
    );
    expect(first?.event.category).toBe('yellow_card');

    const second = sel.consider([{ category: 'yellow_card', tick: 2 }], 10_000);
    expect(second?.event.category).toBe('yellow_card');
    expect(second?.line.id).not.toBe(first?.line.id);
  });

  it('ghép tên ngắn hoặc #số_áo cho chữ, không động vào chuỗi giọng đọc', () => {
    expect(
      formatCommentarySubject(
        { category: 'goal', tick: 1, playerId: 'home-P5' },
        { 'home-P5': 'Minh' },
      ),
    ).toBe('Minh');
    expect(formatCommentarySubject({ category: 'save', tick: 1, playerId: 'away-GK' })).toBe('#1');
    expect(
      formatCommentarySubject({
        category: 'sub',
        tick: 1,
        playerId: 'home-B1',
        outPlayerId: 'home-P3',
      }),
    ).toBe('▲#8 / ▼#4');
    expect(formatCommentarySubject({ category: 'kickoff', tick: 1 })).toBeNull();
    expect(formatCommentarySubject({ category: 'penalty', tick: 1 })).toBeNull();
  });
});

describe('commentarySettings', () => {
  it('mặc định, parse an toàn, kẹp âm lượng và bỏ qua lỗi storage', () => {
    expect(parseCommentarySettings(null)).toEqual(DEFAULT_COMMENTARY_SETTINGS);
    expect(parseCommentarySettings('{bad json')).toEqual(DEFAULT_COMMENTARY_SETTINGS);
    expect(
      parseCommentarySettings(
        JSON.stringify({ textEnabled: false, voiceEnabled: false, volume: 2 }),
      ),
    ).toEqual({ textEnabled: false, voiceEnabled: false, volume: 1 });
    expect(parseCommentarySettings(JSON.stringify({ volume: -0.5 }))).toEqual({
      ...DEFAULT_COMMENTARY_SETTINGS,
      volume: 0,
    });

    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    saveCommentarySettings({ textEnabled: true, voiceEnabled: false, volume: 0.4 }, storage);
    expect(store.has(COMMENTARY_STORAGE_KEY)).toBe(true);
    expect(loadCommentarySettings(storage)).toEqual({
      textEnabled: true,
      voiceEnabled: false,
      volume: 0.4,
    });

    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadCommentarySettings(broken)).toEqual(DEFAULT_COMMENTARY_SETTINGS);
    expect(() => saveCommentarySettings(DEFAULT_COMMENTARY_SETTINGS, broken)).not.toThrow();
  });
});

describe('createCommentaryAudioPlayer', () => {
  function fakeHost(hasBeenActive = false) {
    const listeners = new Map<string, Set<() => void>>();
    const host: AudioHostLike = {
      navigator: { userActivation: { hasBeenActive } },
      addEventListener: (type, fn) => {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener: (type, fn) => {
        listeners.get(type)?.delete(fn);
      },
    };
    return {
      host,
      fire: (type: string) => {
        for (const fn of [...(listeners.get(type) ?? [])]) fn();
      },
    };
  }

  function fakeAudio(src: string, playFn: () => Promise<void> | void = () => {}) {
    const listeners = new Map<string, Set<() => void>>();
    const obj: AudioElementLike & { played: number; paused: number } = {
      src,
      preload: 'none',
      volume: 1,
      currentTime: 0,
      played: 0,
      paused: 0,
      play: () => {
        obj.played++;
        return playFn();
      },
      pause: () => {
        obj.paused++;
      },
      addEventListener: (type, fn) => {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener: (type, fn) => {
        listeners.get(type)?.delete(fn);
      },
    };
    return {
      obj,
      emitError: () => {
        for (const fn of [...(listeners.get('error') ?? [])]) fn();
      },
    };
  }

  it('tải lười, đợi thao tác đầu tiên (autoplay), ngắt câu cũ, en không phát', () => {
    const created: ReturnType<typeof fakeAudio>[] = [];
    const { host, fire } = fakeHost(false);
    const player = createCommentaryAudioPlayer({
      host,
      createAudio: (src) => {
        const a = fakeAudio(src);
        created.push(a);
        return a.obj;
      },
    });

    // Chưa gọi play -> chưa tạo Audio nào.
    expect(created).toHaveLength(0);

    // Chưa có tương tác người dùng -> không tải/không phát.
    player.play('kickoff_01');
    expect(created).toHaveLength(0);

    // Sau thao tác đầu tiên -> tải lười và phát.
    fire('pointerdown');
    player.play('kickoff_01');
    expect(created).toHaveLength(1);
    expect(created[0]!.obj.src).toBe('/audio/commentary/vi/kickoff_01.mp3');
    expect(created[0]!.obj.played).toBe(1);

    // Câu sau luôn phát được, kể cả khi câu trước đã đọc xong (từng bị im từ câu thứ hai).
    player.play('goal_01');
    expect(created[0]!.obj.paused).toBe(1);
    expect(created[1]!.obj.played).toBe(1);

    // Đổi sang en -> dừng ngay và không tạo thêm Audio.
    player.setSettings({ textEnabled: true, voiceEnabled: true, volume: 0.8 }, 'en');
    expect(created[1]!.obj.paused).toBe(1);
    player.play('save_01');
    expect(created).toHaveLength(2);
    player.dispose();
  });

  it('tắt giọng hoặc thiếu file âm thanh thì không ném lỗi', async () => {
    const created: ReturnType<typeof fakeAudio>[] = [];
    const { host } = fakeHost(true);
    const player = createCommentaryAudioPlayer({
      host,
      createAudio: (src) => {
        const a = fakeAudio(src, () => Promise.reject(new Error('missing')));
        created.push(a);
        return a.obj;
      },
    });

    player.setSettings({ textEnabled: true, voiceEnabled: false, volume: 0.8 }, 'vi');
    player.play('goal_01');
    expect(created).toHaveLength(0);

    player.setSettings({ textEnabled: true, voiceEnabled: true, volume: 0.5 }, 'vi');
    expect(() => player.play('goal_02')).not.toThrow();
    await Promise.resolve();
    created[0]!.emitError();

    // Sau error event, không thử tạo lại file đã lỗi.
    player.play('goal_02');
    expect(created).toHaveLength(1);
    player.dispose();
  });
});
