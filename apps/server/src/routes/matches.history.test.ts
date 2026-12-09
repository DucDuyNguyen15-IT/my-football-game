import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { MatchHistoryResponse } from '@pitch/shared';
import { seedCards } from '../db/seed';
import { matches, users } from '../db/schema';
import { createTestApp, FakeClock, resetTestData, testDb } from '../../test/helpers';

const clock = new FakeClock();
const { app } = createTestApp(clock);
afterAll(() => app.close());
beforeEach(async () => {
  clock.set('2026-01-01T00:00:00Z');
  await resetTestData(testDb());
  await seedCards(testDb());
});

async function signup(username: string): Promise<{ sid: string; id: number }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'mat-khau-dai', acceptTerms: true },
    headers: { 'content-type': 'application/json' },
  });
  expect(res.statusCode).toBe(201);
  const [u] = await testDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username));
  return { sid: res.cookies.find((c) => c.name === 'sid')!.value, id: u!.id };
}

let n = 0;
async function row(userId: number, v: Partial<typeof matches.$inferInsert> = {}) {
  await testDb()
    .insert(matches)
    .values({
      userId,
      tokenHash: `h${++n}`,
      difficulty: 'easy',
      seed: 1,
      squadSnapshot: {},
      rewardEligible: true,
      startedAt: new Date('2026-01-01T00:00:00Z'),
      finishedAt: new Date('2026-01-01T00:10:00Z'),
      status: 'finished',
      homeGoals: 2,
      awayGoals: 1,
      outcome: 'win',
      reward: 100,
      ...v,
    });
}

const get = (url: string, sid?: string) =>
  app.inject({ method: 'GET', url, ...(sid && { cookies: { sid } }) });

describe('GET /api/v1/matches (lịch sử trận)', () => {
  it('chưa đăng nhập → 401', async () => {
    expect((await get('/api/v1/matches')).statusCode).toBe(401);
  });

  it('chỉ trận đã xong của mình, mới nhất trước, đủ ba loại; đối thủ chỉ lộ username', async () => {
    const a = await signup('nguoi_a');
    const b = await signup('nguoi_b');
    await row(a.id, { difficulty: 'hard' });
    await row(a.id, {
      mode: 'pvp_ranked',
      opponentUserId: b.id,
      outcome: 'loss',
      homeGoals: 0,
      reward: 0,
    });
    await row(a.id, {
      mode: 'pvp_friendly',
      opponentUserId: b.id,
      outcome: 'shootout_win',
      homeGoals: 1,
      awayGoals: 1,
    });
    await row(a.id, {
      status: 'started',
      finishedAt: null,
      outcome: null,
      homeGoals: null,
      awayGoals: null,
    });
    await row(a.id, {
      mode: 'pvp_friendly',
      status: 'expired',
      outcome: null,
      homeGoals: null,
      awayGoals: null,
    });
    await row(b.id);
    const res = await get('/api/v1/matches', a.sid);
    expect(res.statusCode).toBe(200);
    const { items, nextCursor } = MatchHistoryResponse.parse(res.json()).data;
    expect(nextCursor).toBeNull();
    expect(items.map((i) => i.mode)).toEqual(['pvp_friendly', 'pvp_ranked', 'cpu']);
    expect(items.map((i) => i.opponent)).toEqual(['nguoi_b', 'nguoi_b', null]);
    expect(items.map((i) => i.difficulty)).toEqual([null, null, 'hard']);
    expect(items[1]).toMatchObject({ outcome: 'loss', goalsFor: 0, goalsAgainst: 1, reward: 0 });
    expect(Object.keys(items[0]!)).not.toContain('opponentUserId');
  });

  it('phân trang bằng cursor; limit bị chặn ở 50', async () => {
    const a = await signup('nguoi_a');
    for (let i = 0; i < 5; i++) await row(a.id);
    const p1 = MatchHistoryResponse.parse(
      (await get('/api/v1/matches?limit=2', a.sid)).json(),
    ).data;
    expect(p1.items).toHaveLength(2);
    expect(p1.nextCursor).toBe(p1.items[1]!.id);
    const p2 = MatchHistoryResponse.parse(
      (await get(`/api/v1/matches?limit=2&cursor=${p1.nextCursor}`, a.sid)).json(),
    ).data;
    const p3 = MatchHistoryResponse.parse(
      (await get(`/api/v1/matches?limit=2&cursor=${p2.nextCursor}`, a.sid)).json(),
    ).data;
    expect([...p1.items, ...p2.items, ...p3.items].map((i) => i.id)).toEqual(
      [...p1.items, ...p2.items, ...p3.items]
        .map((i) => i.id)
        .sort((x, y) => Number(y) - Number(x)),
    );
    expect(p3.items).toHaveLength(1);
    expect(p3.nextCursor).toBeNull();
    expect((await get('/api/v1/matches?limit=51', a.sid)).statusCode).toBe(400);
    expect((await get('/api/v1/matches?limit=0', a.sid)).statusCode).toBe(400);
    expect((await get('/api/v1/matches?cursor=abc', a.sid)).statusCode).toBe(400);
  });
});
