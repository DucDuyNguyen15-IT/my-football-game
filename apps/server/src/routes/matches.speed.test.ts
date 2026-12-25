// F18: chống gian lận tốc độ trận — chỉ nhận tốc độ cố định, chốt lúc bắt đầu, không tin lúc nộp.
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { StartMatchResponse, type MatchSpeed, type StartedMatch } from '@pitch/shared';
import { buildMatchSetup, playScriptedMatch } from '@pitch/sim';
import { MATCH_REWARD } from '../config/economy';
import { seedCards } from '../db/seed';
import { coinTransactions, matches } from '../db/schema';
import {
  expectedRealMsForTicks,
  minDurationMsForSpeed,
  pctToSpeed,
  speedToPct,
} from '../services/matches';
import { createTestApp, FakeClock, resetTestData, testDb } from '../../test/helpers';

const clock = new FakeClock();
let counter = 0;
const { app } = createTestApp(clock, { replay: 'real', rng: (n) => (counter++ * 7919 + 13) % n });
afterAll(() => app.close());

beforeEach(async () => {
  counter = 0;
  clock.set('2026-01-01T00:00:00Z');
  await resetTestData(testDb());
  await seedCards(testDb());
});

const json = { 'content-type': 'application/json' };
const MIN = 60_000;

async function signup(): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'speed_tester', password: 'mat-khau-dai', acceptTerms: true },
    headers: json,
  });
  return res.cookies.find((c) => c.name === 'sid')!.value;
}

const rawStart = (sid: string, payload: object) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/matches',
    payload,
    headers: json,
    cookies: { sid },
  });

const startMatch = async (sid: string, speed?: MatchSpeed) =>
  StartMatchResponse.parse(
    (
      await rawStart(sid, {
        difficulty: 'easy',
        ...(speed !== undefined && { speed }),
      })
    ).json(),
  ).data;

const submit = (sid: string, m: StartedMatch, body: object) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/matches/${m.matchId}/result`,
    payload: { token: m.token, ...body },
    headers: json,
    cookies: { sid },
  });

function play(m: StartedMatch, inputSeed: number) {
  const setup = buildMatchSetup({ ...m, difficulty: 'easy' });
  const { log, final } = playScriptedMatch(setup, inputSeed);
  const so = final.shootout;
  const goals = (k: boolean[]) => k.filter(Boolean).length;
  return {
    ticks: final.tick,
    body: {
      inputLog: log,
      homeGoals: final.score.home,
      awayGoals: final.score.away,
      ...(so && { shootout: { home: goals(so.home), away: goals(so.away) } }),
    },
  };
}

const rewards = async () =>
  testDb().select().from(coinTransactions).where(eq(coinTransactions.type, 'match_reward'));

describe('hàm tính thời gian theo tốc độ (F18)', () => {
  it('ánh xạ tốc độ ↔ phần trăm nguyên chặt chẽ', () => {
    expect(speedToPct(0.75)).toBe(75);
    expect(speedToPct(1)).toBe(100);
    expect(speedToPct(1.25)).toBe(125);
    expect(speedToPct(1.5)).toBe(150);
    expect(pctToSpeed(75)).toBe(0.75);
    expect(pctToSpeed(100)).toBe(1);
    expect(pctToSpeed(125)).toBe(1.25);
    expect(pctToSpeed(150)).toBe(1.5);
    expect(pctToSpeed(200)).toBe(1);
  });

  it('trận 1× giữ nguyên ngưỡng cũ 360 s; tốc độ khác chia theo tốc độ đã chốt', () => {
    expect(minDurationMsForSpeed(360, 1)).toBe(360_000);
    expect(minDurationMsForSpeed(360, 1.5)).toBe(240_000);
    expect(minDurationMsForSpeed(360, 1.25)).toBe(288_000);
    expect(minDurationMsForSpeed(360, 0.75)).toBe(480_000);
    expect(expectedRealMsForTicks(21_600, 1)).toBeCloseTo(360_000, 5);
    expect(expectedRealMsForTicks(21_600, 1.5)).toBeCloseTo(240_000, 5);
  });
});

describe('POST /matches & /result — tốc độ trận (F18)', { timeout: 30_000 }, () => {
  it('từ chối tốc độ lạ ở schema (400) và mặc định 1× khi không gửi', async () => {
    const sid = await signup();
    for (const bad of [0, -1, 0.5, 1.1, 2, 1.5001, '1.5', null]) {
      const res = await rawStart(sid, { difficulty: 'easy', speed: bad });
      expect(res.statusCode, `speed=${String(bad)}`).toBe(400);
    }
    const def = await startMatch(sid);
    expect(def.speed).toBe(1);
    const [row] = await testDb()
      .select({ speedPct: matches.speedPct })
      .from(matches)
      .where(eq(matches.id, Number(def.matchId)));
    expect(row!.speedPct).toBe(100);
  });

  it('ràng buộc CHECK DB chặn speed_pct ngoài (75, 100, 125, 150)', async () => {
    const sid = await signup();
    const m = await startMatch(sid, 1);
    let err: { constraint?: string; code?: string } | undefined;
    try {
      await testDb()
        .update(matches)
        .set({ speedPct: 200 })
        .where(eq(matches.id, Number(m.matchId)));
    } catch (e) {
      err = ((e as { cause?: unknown }).cause ?? e) as { constraint?: string; code?: string };
    }
    expect(err?.code).toBe('23514');
    expect(err?.constraint).toBe('matches_speed_pct_valid');
  });

  it('trận 1,5× nộp đúng hạn được thưởng; nộp sớm hơn 240 s hoặc sớm hơn nhịp 1,5× bị từ chối', async () => {
    const sid = await signup();
    const m = await startMatch(sid, 1.5);
    expect(m.speed).toBe(1.5);
    const g = play(m, 11);

    clock.advance(239 * 1000);
    expect((await submit(sid, m, g.body)).statusCode).toBe(422);
    expect(await rewards()).toHaveLength(0);

    // Đủ 240 s nhưng chưa đủ thời gian thật cho toàn bộ số tick ở 1,5× (nếu trận dài > 245 s ở 1,5×).
    const needMs = expectedRealMsForTicks(g.ticks, 1.5);
    if (needMs > 246_000) {
      clock.set('2026-01-01T00:00:00Z');
      clock.advance(240_500);
      expect((await submit(sid, m, g.body)).statusCode).toBe(422);
    }

    clock.set('2026-01-01T00:00:00Z');
    clock.advance(needMs + 1000);
    const res = await submit(sid, m, g.body);
    expect(res.statusCode, res.body).toBe(200);
    const { outcome, reward } = res.json().data;
    expect(reward).toBe(MATCH_REWARD.easy[outcome as keyof typeof MATCH_REWARD.easy]);
    expect(await rewards()).toHaveLength(reward > 0 ? 1 : 0);
  });

  it('trận 1× chạy nhanh (~260 s) vẫn bị từ chối dù đủ hạn cho 1,5×; không thể khai 1,5× lúc nộp', async () => {
    const sid = await signup();
    const m = await startMatch(sid, 1);
    const g = play(m, 12);

    // 260 s > 240 s (đủ cho 1,5×) nhưng < 360 s (ngưỡng 1×) → phải từ chối kể cả gửi kèm speed: 1.5.
    clock.advance(260 * 1000);
    const fast = await submit(sid, m, g.body);
    expect(fast.statusCode).toBe(422);
    expect(fast.json().error.code).toBe('match_token_invalid');

    const spoof = await submit(sid, m, { ...g.body, speed: 1.5 });
    expect(spoof.statusCode).toBe(422);
    expect(spoof.json().error.code).toBe('match_token_invalid');
    expect(await rewards()).toHaveLength(0);

    // Đủ thời gian thực cho 1× thì vẫn nộp bình thường.
    clock.set('2026-01-01T00:00:00Z');
    clock.advance(expectedRealMsForTicks(g.ticks, 1) + MIN);
    expect((await submit(sid, m, g.body)).statusCode).toBe(200);
  });

  it('trận 0,75× nộp ở 360 s (đủ 1× nhưng sớm cho 0,75×) bị từ chối; đủ hạn thì 200', async () => {
    const sid = await signup();
    const m = await startMatch(sid, 0.75);
    const g = play(m, 13);

    clock.advance(360 * 1000);
    expect((await submit(sid, m, g.body)).statusCode).toBe(422);
    expect(await rewards()).toHaveLength(0);

    clock.set('2026-01-01T00:00:00Z');
    clock.advance(expectedRealMsForTicks(g.ticks, 0.75) + 1000);
    expect((await submit(sid, m, g.body)).statusCode).toBe(200);
  });
});
