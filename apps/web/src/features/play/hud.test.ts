import { describe, expect, it } from 'vitest';
import { computeOvr, type Card, type MatchTeamSetup } from '@pitch/shared';
import { createMatch, starterLikeTeam, cpuEasyTeam, substitute, type MatchState } from '@pitch/sim';
import {
  canSwap,
  formatClock,
  hudEvents,
  loadSavedDifficulty,
  matchOutcome,
  readDevOptions,
  resultBody,
  sameHud,
  saveDifficulty,
  stoppageMinutes,
  shootoutOutcome,
  shootoutScore,
  staminaLevel,
  subOptions,
  toHudSnapshot,
} from './hud';

const match = (): MatchState =>
  createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 });

describe('formatClock', () => {
  it('giờ chính thức hiện phút', () => {
    expect(formatClock({ minute: 0, addedMinute: 0, addedMinutes: null })).toBe("0'");
    expect(formatClock({ minute: 67, addedMinute: 0, addedMinutes: null })).toBe("67'");
  });
  it('bù giờ hiện 45+N / 90+N', () => {
    expect(formatClock({ minute: 45, addedMinute: 2, addedMinutes: 3 })).toBe("45+2'");
    expect(formatClock({ minute: 90, addedMinute: 1, addedMinutes: 1 })).toBe("90+1'");
  });
});

describe('staminaLevel', () => {
  it('đổi màu ở mốc 50% và 30% (DESIGN §6.2)', () => {
    expect(staminaLevel(80)).toBe('ok');
    expect(staminaLevel(50)).toBe('ok');
    expect(staminaLevel(49.9)).toBe('low');
    expect(staminaLevel(30)).toBe('low');
    expect(staminaLevel(29.9)).toBe('critical');
  });
});

describe('matchOutcome', () => {
  it('theo tỉ số đội nhà', () => {
    expect(matchOutcome({ home: 2, away: 1 })).toBe('win');
    expect(matchOutcome({ home: 1, away: 1 })).toBe('draw');
    expect(matchOutcome({ home: 0, away: 3 })).toBe('loss');
  });
});

describe('toHudSnapshot / sameHud', () => {
  it('lấy cầu thủ đang điều khiển, thể lực làm tròn', () => {
    const s = match();
    const hud = toHudSnapshot(s);
    expect(hud.controlled?.id).toBe(s.controlledId.home);
    expect(hud.controlled?.stamina).toBe(100);
    expect(hud.clock).toBe("0'");
    expect(hud.score).toEqual({ home: 0, away: 0 });
  });

  it('thay đổi lẻ trong một tick không làm HUD vẽ lại', () => {
    const s = match();
    const a = toHudSnapshot(s);
    const players = s.players.map((p) => (p.id === s.controlledId.home ? { ...p, stamina: 99.8 } : p));
    expect(sameHud(a, toHudSnapshot({ ...s, players, tick: s.tick + 1 }))).toBe(true);
    expect(sameHud(a, toHudSnapshot({ ...s, score: { home: 1, away: 0 } }))).toBe(false);
  });

  it('halfTimeReady theo đội của người xem', () => {
    const s = { ...match(), halfTimeReady: ['away' as const] };
    expect(toHudSnapshot(s, undefined, 'away').halfTimeReady).toBe(true);
    expect(toHudSnapshot(s, undefined, 'home').halfTimeReady).toBe(false);
    expect(sameHud(toHudSnapshot(match(), undefined, 'away'), toHudSnapshot(s, undefined, 'away'))).toBe(false);
  });
});

describe('hudEvents', () => {
  it('báo bàn thắng và thẻ phạt mới', () => {
    const s = match();
    const before = toHudSnapshot(s);
    const victim = s.players.find((p) => p.team === 'away')!;
    const after = toHudSnapshot({
      ...s,
      score: { home: 1, away: 0 },
      bookings: [{ playerId: victim.id, team: 'away', card: 'yellow', tick: 10 }],
    });
    const events = hudEvents(before, after);
    expect(events.map((e) => e.kind)).toEqual(['goal', 'yellow']);
    expect(events[0]!.team).toBe('home');
    expect(events[1]!.text).toContain('Thẻ vàng');
  });

  it('báo phạm lỗi: phạt đền / đá phạt cho đội nào', () => {
    const s = match();
    const before = toHudSnapshot({ ...s, phase: 'play', restart: null });
    const restart = (type: 'penalty' | 'free_kick') =>
      toHudSnapshot({
        ...s,
        phase: 'dead_ball',
        restart: {
          type,
          team: 'home',
          spot: { x: 0, y: 0 },
          takerId: 'home-P5',
          startTick: 1,
          readyTick: 1,
        },
      });
    expect(hudEvents(before, restart('penalty'))).toEqual([
      { kind: 'foul', team: 'home', text: "0' Phạt đền · Nhà" },
    ]);
    expect(hudEvents(before, restart('free_kick'))[0]?.text).toBe("0' Đá phạt · Nhà");
    // Cùng tình huống ở snapshot sau không báo lại.
    expect(hudEvents(restart('penalty'), restart('penalty'))).toEqual([]);
  });

  it('không có gì đổi thì không có sự kiện', () => {
    const hud = toHudSnapshot(match());
    expect(hudEvents(hud, hud)).toEqual([]);
  });
});

describe('readDevOptions', () => {
  const dev = { DEV: true, MODE: 'development' };
  it('dev: đọc ?half và ?autopilot', () => {
    expect(readDevOptions('?half=20&autopilot=1', dev)).toEqual({
      halfLengthSec: 20,
      autopilot: true,
    });
  });
  it('MODE test cũng đọc', () => {
    expect(readDevOptions('?half=10', { DEV: false, MODE: 'test' })).toEqual({ halfLengthSec: 10 });
  });
  it('bỏ qua giá trị sai', () => {
    expect(readDevOptions('?half=abc&autopilot=0', dev)).toEqual({});
    expect(readDevOptions('?half=-5', dev)).toEqual({});
  });
  it('production bỏ qua mọi tham số', () => {
    expect(readDevOptions('?half=20&autopilot=1', { DEV: false, MODE: 'production' })).toEqual({});
  });
});

describe('thay người trên HUD', () => {
  it('báo sự kiện thay người với số áo người vào/ra, giảm lượt còn lại', () => {
    const s = match();
    const before = toHudSnapshot(s);
    const r = substitute(s, 'home', 'home-P2', 'B1');
    if (!r.ok) throw new Error('phải hợp lệ');
    const after = toHudSnapshot(r.state, before);
    expect(after.subsLeft).toBe(2);
    expect(sameHud(before, after)).toBe(false);
    const [e] = hudEvents(before, after);
    expect(e).toMatchObject({ kind: 'sub', team: 'home' });
    expect(e!.text).toContain('#8 vào, #3 ra');
  });

  it('subOptions: 7 người trên sân và dự bị đội nhà; người vào mang số áo của mình', () => {
    const r = substitute(match(), 'home', 'home-P2', 'B1');
    if (!r.ok) throw new Error('phải hợp lệ');
    const o = subOptions(r.state);
    expect(o.onPitch).toHaveLength(7);
    expect(o.onPitch.find((p) => p.id === 'home-B1')!.number).toBe(8);
    expect(o.bench.some((b) => b.slot === 'B1')).toBe(false);
  });

  it('subOptions: ánh xạ slot -> cardId và thông tin thẻ cả trước lẫn sau khi thay người', () => {
    const base = starterLikeTeam;
    const cards = new Map<string, Card>();
    const homeTeam: MatchTeamSetup = {
      formation: base.formation,
      players: base.players.map((p, idx) => {
        const cardId = `c-${p.slot}`;
        const card: Card = {
          id: cardId,
          code: `${p.position}-000${idx + 1}`,
          name: `Test Player${p.slot}`,
          nickname: `Biệt danh ${p.slot}`,
          position: p.position,
          rarity: idx % 2 === 0 ? 'gold' : 'silver',
          stats: p.stats,
          ovr: computeOvr(p.position, p.stats),
          avatarSeed: `seed-${p.slot}`,
          foot: 'right',
          weakFoot: 3,
          skillMoves: 3,
        };
        cards.set(cardId, card);
        return { ...p, cardId, level: idx === 1 ? 2 : 0 };
      }),
    };
    const state = createMatch({ home: homeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 });
    const before = subOptions(state, homeTeam.players, cards);
    const p2Before = before.onPitch.find((p) => p.id === 'home-P2')!;
    const b1Before = before.bench.find((b) => b.slot === 'B1')!;
    expect(p2Before).toMatchObject({
      cardId: 'c-P2',
      name: 'Test PlayerP2',
      shortName: 'PlayerP2',
      avatarSeed: 'seed-P2',
      rarity: 'gold',
      ovr: computeOvr(homeTeam.players[2]!.position, homeTeam.players[2]!.stats),
    });
    expect(b1Before).toMatchObject({
      cardId: 'c-B1',
      name: 'Test PlayerB1',
      shortName: 'PlayerB1',
      avatarSeed: 'seed-B1',
      stamina: 100,
    });

    const subbed = substitute(state, 'home', 'home-P2', 'B1');
    if (!subbed.ok) throw new Error('phải hợp lệ');
    const after = subOptions(subbed.state, homeTeam.players, cards);
    const b1OnPitch = after.onPitch.find((p) => p.id === 'home-B1')!;
    expect(b1OnPitch).toMatchObject({
      id: 'home-B1',
      number: 8,
      cardId: 'c-B1',
      name: 'Test PlayerB1',
      shortName: 'PlayerB1',
      avatarSeed: 'seed-B1',
    });
    expect(after.bench.some((b) => b.slot === 'B1')).toBe(false);
  });

  it('canSwap: thủ môn chỉ đổi thủ môn', () => {
    expect(canSwap('GK', 'GK')).toBe(true);
    expect(canSwap('GK', 'DF')).toBe(false);
    expect(canSwap('MF', 'FW')).toBe(true);
    expect(canSwap('MF', 'GK')).toBe(false);
  });

  it('subWindow: chờ phạt đền thì đóng', () => {
    const s = match();
    expect(toHudSnapshot(s).subWindow).toBe('open');
    const pen: MatchState = { ...s, restart: { ...s.restart!, type: 'penalty' } };
    expect(toHudSnapshot(pen).subWindow).toBe('closed');
  });
});

describe('luân lưu trên HUD', () => {
  const withShootout = (home: boolean[], away: boolean[], turn: 'home' | 'away' | null = null) => {
    const s = match();
    return toHudSnapshot({
      ...s,
      phase: turn ? 'shootout' : 'full_time',
      restart: turn ? s.restart && { ...s.restart, team: turn } : null,
      shootout: { home, away, first: 'home', kicking: turn ?? 'home', kickTick: null },
    });
  };

  it('báo từng lượt vào / hỏng', () => {
    const before = withShootout([true], [], 'away');
    const after = withShootout([true], [false], 'home');
    expect(sameHud(before, after)).toBe(false);
    const [e] = hudEvents(before, after);
    expect(e).toMatchObject({ kind: 'shootout', team: 'away', text: 'Luân lưu · Khách: Hỏng' });
  });

  it('kết quả: trận vẫn hoà, kèm thắng/thua luân lưu', () => {
    const hud = withShootout([true, true, true], [false, false, false]);
    expect(shootoutScore(hud.shootout!)).toEqual({ home: 3, away: 0 });
    expect(shootoutOutcome(hud)).toBe('win');
    expect(shootoutOutcome(withShootout([false, false, false], [true, true, true]))).toBe('loss');
    expect(shootoutOutcome(toHudSnapshot(match()))).toBeNull();
  });

  it('body nộp kết quả: tỉ số chính + số bàn luân lưu, giữ nguyên token', () => {
    const hud = withShootout([true, true, false, true], [false, true, false, false]);
    expect(resultBody('tok', hud, 'LOG')).toEqual({
      token: 'tok',
      inputLog: 'LOG',
      homeGoals: hud.score.home,
      awayGoals: hud.score.away,
      shootout: { home: 3, away: 1 },
    });
  });
});

describe('resultBody', () => {
  it('không có luân lưu → không gửi `shootout`', () => {
    const hud = { ...toHudSnapshot(match()), score: { home: 2, away: 1 } };
    expect(resultBody('abc', hud, 'LOG')).toEqual({
      token: 'abc',
      inputLog: 'LOG',
      homeGoals: 2,
      awayGoals: 1,
    });
  });
});

describe('bù giờ trên HUD', () => {
  it('chưa hết giờ chính thức, hoặc bù 0 phút: không hiện', () => {
    expect(stoppageMinutes({ phase: 'play', addedMinutes: null })).toBeNull();
    expect(stoppageMinutes({ phase: 'play', addedMinutes: 0 })).toBeNull();
  });

  it('đã công bố và hiệp còn đá (cả lúc bóng chết): hiện tổng số phút bù', () => {
    expect(stoppageMinutes({ phase: 'play', addedMinutes: 2 })).toBe(2);
    expect(stoppageMinutes({ phase: 'dead_ball', addedMinutes: 3 })).toBe(3);
    expect(stoppageMinutes({ phase: 'kickoff', addedMinutes: 1 })).toBe(1);
  });

  it('hết hiệp / luân lưu / hết trận: thôi hiện', () => {
    for (const phase of ['half_time', 'shootout', 'full_time'] as const) {
      expect(stoppageMinutes({ phase, addedMinutes: 2 })).toBeNull();
    }
  });

  it('snapshot đổi khi vừa công bố bù giờ (React vẽ lại, bảng bật lên)', () => {
    const s = match();
    const before = toHudSnapshot({ ...s, phase: 'play' });
    const after = toHudSnapshot({ ...s, phase: 'play', addedMinutes: 2 });
    expect(before.stoppage).toBeNull();
    expect(after.stoppage).toBe(2);
    expect(sameHud(before, after)).toBe(false);
  });
});

describe('nhớ độ khó lần trước (nguyên tắc 20)', () => {
  it('lưu và đọc lại độ khó, mặc định easy khi chưa có hoặc localStorage lỗi', () => {
    const map = new Map<string, string>();
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    } as unknown as Storage;

    expect(loadSavedDifficulty(store)).toBe('easy');
    saveDifficulty(store, 'hard');
    expect(loadSavedDifficulty(store)).toBe('hard');
    saveDifficulty(store, 'easy');
    expect(loadSavedDifficulty(store)).toBe('easy');

    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    } as unknown as Storage;
    expect(() => saveDifficulty(broken, 'hard')).not.toThrow();
    expect(loadSavedDifficulty(broken)).toBe('easy');
    expect(loadSavedDifficulty(null)).toBe('easy');
  });
});
