import { GOAL_HEIGHT, GOAL_WIDTH, HALF_LENGTH, HALF_WIDTH } from '../pitch';
import { GRAVITY } from '../physics/ball';
import { attackSign } from '../actions/shoot';
import { matchClock } from '../rules/clock';
import { TICK_RATE } from '../tick';
import type { MatchState, MatchStats, TeamSide } from '../types';

/*
 * Số liệu sau trận, chỉ để hiển thị (không ảnh hưởng thưởng, không nằm trong `stateHash`).
 * Suy ra từ thay đổi giữa hai state liên tiếp nên không đổi hành vi sim.
 */

/** Lưới bản đồ nhiệt: `HEAT_COLS` ô dọc sân × `HEAT_ROWS` ô ngang, ô (col, row) ở `col * HEAT_ROWS + row`. */
export const HEAT_COLS = 12;
export const HEAT_ROWS = 8;
/** Lấy mẫu 4 lần/giây: đủ cho bản đồ nhiệt mà không phải copy lưới mỗi tick. */
export const HEAT_SAMPLE_TICKS = TICK_RATE / 4;

const emptyHeat = () => new Array<number>(HEAT_COLS * HEAT_ROWS).fill(0);
const heatCell = (v: number, half: number, n: number) =>
  Math.min(n - 1, Math.max(0, Math.floor(((v + half) / (2 * half)) * n)));

/**
 * Cộng vị trí cầu thủ (trừ thủ môn) vào lưới của đội họ. Toạ độ xoay theo chiều tấn công nên
 * đội nào cũng tấn công về +x (col lớn) ở cả hai hiệp.
 */
function sampleHeat(state: MatchState, prev: MatchStats['heat']): MatchStats['heat'] {
  const heat = { home: [...prev.home], away: [...prev.away] };
  for (const p of state.players) {
    if (p.position === 'GK') continue;
    const sign = attackSign(p.team, state.half);
    const i =
      heatCell(sign * p.pos.x, HALF_LENGTH, HEAT_COLS) * HEAT_ROWS +
      heatCell(sign * p.pos.y, HALF_WIDTH, HEAT_ROWS);
    heat[p.team][i]! += 1;
  }
  return heat;
}

/** Đường chuyền cuối cùng chỉ tính kiến tạo nếu cách bàn thắng không quá chừng này tick. */
export const ASSIST_MAX_TICKS = 10 * TICK_RATE;

export const createMatchStats = (): MatchStats => ({
  possessionTicks: { home: 0, away: 0 },
  shotsOnTarget: { home: 0, away: 0 },
  goals: [],
  lastTouch: null,
  prevTouch: null,
  heat: { home: emptyHeat(), away: emptyHeat() },
});

/**
 * Cú sút "trúng đích": ngay lúc bóng rời chân, đường bay thẳng (bỏ qua sức cản/xoáy) vào trong hai
 * cột và dưới xà ở vạch cuối khung thành đối phương. Thủ môn cản hay bóng vào lưới đều tính trúng
 * đích vì bóng đã hướng vào khung; sút ra ngoài thì không.
 */
export function isOnTarget(state: MatchState, team: TeamSide): boolean {
  const sign = attackSign(team, state.half);
  const { pos, vel, z, vz } = state.ball;
  if (vel.x * sign <= 1e-6) return false;
  const t = (sign * HALF_LENGTH - pos.x) / vel.x;
  if (t < 0) return false;
  const y = pos.y + vel.y * t;
  const h = z + vz * t - 0.5 * GRAVITY * t * t;
  return Math.abs(y) <= GOAL_WIDTH / 2 && h <= GOAL_HEIGHT;
}

/**
 * Cập nhật số liệu sau một tick `prev → next`. Kiểm soát bóng = số tick có người giữ bóng (bóng dính
 * chân) trong lúc đang chơi; bóng tự do không tính cho đội nào, tỉ lệ = tick đội mình / tổng hai đội.
 */
export function trackStats(prev: MatchState, next: MatchState): MatchStats {
  let { lastTouch, prevTouch } = prev.stats;
  const possessionTicks = { ...prev.stats.possessionTicks };
  const shotsOnTarget = { ...prev.stats.shotsOnTarget };
  let goals = prev.stats.goals;

  const owner = next.ballOwnerId ? next.players.find((p) => p.id === next.ballOwnerId) : undefined;
  if (owner && next.phase === 'play') possessionTicks[owner.team] += 1;

  for (const team of ['home', 'away'] as const) {
    if (next.shots[team] > prev.shots[team] && isOnTarget(next, team)) shotsOnTarget[team] += 1;
  }

  // Chạm bóng: người dẫn bóng, hoặc người vừa đá (kickLock đổi) — đủ cho chuyền, sút, đánh đầu.
  const kicker = next.kickLock && next.kickLock !== prev.kickLock ? next.kickLock.playerId : null;
  const toucherId = owner?.id ?? kicker;
  if (toucherId && toucherId !== lastTouch?.playerId) {
    const team = (owner ?? next.players.find((p) => p.id === toucherId))?.team;
    if (team) {
      prevTouch = lastTouch?.team === team ? lastTouch : null;
      lastTouch = { playerId: toucherId, team, tick: next.tick };
    }
  }

  for (const team of ['home', 'away'] as const) {
    if (next.score[team] <= prev.score[team]) continue;
    const own = lastTouch !== null && lastTouch.team !== team;
    const assist =
      !own && lastTouch && prevTouch && next.tick - prevTouch.tick <= ASSIST_MAX_TICKS
        ? prevTouch.playerId
        : null;
    const c = matchClock(prev);
    goals = [
      ...goals,
      {
        team,
        scorerId: lastTouch?.playerId ?? null,
        assistId: assist,
        ownGoal: own,
        tick: next.tick,
        minute: c.minute,
        addedMinute: c.addedMinute,
      },
    ];
    lastTouch = null;
    prevTouch = null;
  }
  const sampled =
    next.phase === 'play' &&
    !next.deadPause &&
    !next.shootout &&
    next.tick % HEAT_SAMPLE_TICKS === 0;
  const heat = sampled ? sampleHeat(next, prev.stats.heat) : prev.stats.heat;
  return { possessionTicks, shotsOnTarget, goals, lastTouch, prevTouch, heat };
}
