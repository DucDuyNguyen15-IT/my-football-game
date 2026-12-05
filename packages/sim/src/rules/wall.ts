import { attackSign } from '../actions/shoot';
import { add, length, normalize, scale, sub, vec2 } from '../math/vec2';
import { GOAL_WIDTH, HALF_LENGTH, isInsidePitch } from '../pitch';
import type { PlayerState, WallSlot } from '../types';
import type { RestartPlan } from './restarts';

/*
 * Hàng rào đá phạt (luật 13): đội phòng ngự xếp 1–4 người cách bóng 9,15 m trên đường bóng → khung
 * thành, lệch về phía cột gần; thủ môn đứng lệch về phía không có hàng rào. Chỉ tính hình học +
 * chọn người, tất định (không rng).
 */

/** Khoảng cách hàng rào tới bóng (m). */
export const WALL_DISTANCE = 9.15;
/** Khoảng cách giữa hai người cạnh nhau trong hàng rào (m). */
export const WALL_SPACING = 0.6;
/** Số người theo khoảng cách bóng → giữa khung: ≤ 20 m: 4; ≤ 25 m: 3; ≤ 30 m: 2; xa hơn: không xếp. */
export const WALL_TIERS = [
  [20, 4],
  [25, 3],
  [30, 2],
] as const;
/** Góc tới khung phải đủ mở: |cos| giữa hướng bóng → khung và trục dọc sân ≥ chừng này (≈ 60°). */
export const WALL_MIN_OPENING = 0.5;
/** Hàng rào nhắm vào điểm này giữa tim khung và cột gần (tỉ lệ nửa bề rộng khung). */
const NEAR_POST_BIAS = 0.5;

/**
 * Xếp hàng rào cho đá phạt `plan`. Rỗng nếu không phải đá phạt, quá xa/quá chéo hoặc sát khung thành.
 * Trả về ô đứng của mỗi người hàng rào (cầu thủ đội phòng ngự không phải thủ môn, gần nhất) và của
 * thủ môn đội phòng ngự.
 */
export function buildWall(
  players: readonly PlayerState[],
  plan: RestartPlan,
  half: 1 | 2,
): Record<string, WallSlot> {
  if (plan.type !== 'free_kick') return {};
  const sign = attackSign(plan.team, half);
  const goal = vec2(sign * HALF_LENGTH, 0);
  const toGoal = sub(goal, plan.spot);
  const dist = length(toGoal);
  if (dist <= WALL_DISTANCE + 1 || Math.abs(toGoal.x) / dist < WALL_MIN_OPENING) return {};
  const tier = WALL_TIERS.find(([max]) => dist <= max);
  if (!tier) return {};
  const side = plan.spot.y >= 0 ? 1 : -1;
  const aim = vec2(goal.x, side * (GOAL_WIDTH / 2) * NEAR_POST_BIAS);
  const dir = normalize(sub(aim, plan.spot));
  const centre = add(plan.spot, scale(dir, WALL_DISTANCE));
  const across = vec2(-dir.y, dir.x);
  const defenders = players.filter((p) => p.team !== plan.team);
  const toBall = (p: PlayerState) => length(sub(p.pos, centre));
  // Gần chỗ rào nhất (cùng khoảng cách → theo id cho tất định), rồi sắp theo vị trí dọc hàng để gán ô.
  const chosen = defenders
    .filter((p) => p.position !== 'GK')
    .sort((a, b) => toBall(a) - toBall(b) || (a.id < b.id ? -1 : 1))
    .slice(0, tier[1]);
  const along = (p: PlayerState) =>
    (p.pos.x - centre.x) * across.x + (p.pos.y - centre.y) * across.y;
  chosen.sort((a, b) => along(a) - along(b) || (a.id < b.id ? -1 : 1));
  const facing = normalize(sub(plan.spot, centre));
  const wall: Record<string, WallSlot> = {};
  chosen.forEach((p, i) => {
    const pos = add(centre, scale(across, (i - (chosen.length - 1) / 2) * WALL_SPACING));
    if (isInsidePitch(pos)) wall[p.id] = { pos, facing };
  });
  // Thủ môn lệch về phía không có hàng rào (hàng rào lệch về cột gần).
  const gk = defenders.find((p) => p.position === 'GK');
  if (gk) {
    wall[gk.id] = {
      pos: vec2(goal.x - sign * 0.8, -side * GOAL_WIDTH * 0.25),
      facing: normalize(sub(plan.spot, gk.pos)),
    };
  }
  return wall;
}
