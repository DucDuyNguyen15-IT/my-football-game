import { describe, expect, it } from 'vitest';
import { cpuEasyTeam, createMatch, starterLikeTeam, type MatchState } from '@pitch/sim';
import { flushPendingSub, queueSub } from './pendingSub';

const base = (): MatchState => ({
  ...createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 7 }),
  phase: 'play',
  shootout: null,
  restart: null,
});
const live = (): MatchState => ({ ...base(), ballDead: false });
const dead = (): MatchState => ({ ...base(), ballDead: true });

function cmd(s: MatchState) {
  const out = s.players.find((p) => p.team === 'home' && p.position !== 'GK')!;
  const bench = s.bench.home.find((p) => p.position !== 'GK')!;
  return { outId: out.id, benchSlot: bench.slot };
}

describe('thay người xếp chờ', () => {
  it('bóng sống: giữ lệnh, chưa thay', () => {
    const s = live();
    const p = queueSub(s, null, cmd(s));
    expect(p).not.toBeNull();
    const r = flushPendingSub(s, p);
    expect(r.applied).toBeNull();
    expect(r.pending).toEqual(p);
    expect(r.state).toBe(s);
  });

  it('bóng chết: áp lệnh và xoá chờ', () => {
    const s = dead();
    const r = flushPendingSub(s, queueSub(s, null, cmd(s)));
    expect(r.applied).not.toBeNull();
    expect(r.pending).toBeNull();
    expect(r.state.subsUsed.home).toBe(1);
  });

  it('lệnh sai cấu trúc bị bỏ, lệnh mới thay lệnh cũ', () => {
    const s = live();
    const a = queueSub(s, null, cmd(s))!;
    expect(queueSub(s, a, { outId: 'khong-co', benchSlot: a.benchSlot })).toBe(a);
    const other = s.players.find(
      (p) => p.team === 'home' && p.position !== 'GK' && p.id !== a.outId,
    )!;
    expect(queueSub(s, a, { ...a, outId: other.id })?.outId).toBe(other.id);
  });

  it('luân lưu thì không áp', () => {
    const s = { ...dead(), restart: { type: 'penalty' } as MatchState['restart'] };
    const r = flushPendingSub(s, cmd(s));
    expect(r.applied).toBeNull();
  });
});
