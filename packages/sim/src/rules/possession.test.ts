import type { PlayerStats } from '@pitch/shared';
import { describe, expect, it } from 'vitest';
import { length, sub, vec2, ZERO, type Vec2 } from '../math/vec2';
import { PLAYER_RADIUS } from '../physics/player';
import {
  CONTROL_FAST_RADIUS_MULT,
  CONTROL_SPEED_RANGE,
  controlRadiusAt,
  controlRadiusFor,
  miscontrolChance,
  MISCONTROL_SPEED_RANGE,
} from '../stats/params';
import type { BallState, PlayerState, TeamSide } from '../types';
import {
  BODY_HEIGHT,
  bodyBlock,
  CONTROL_HEIGHT,
  TURN_LOSS_MIN_SPEED,
  chooseDefensiveSwitchTarget,
  chooseSwitchTarget,
  dribbleBall,
  findCapturer,
  losesBallOnTurn,
} from './possession';

const STATS: PlayerStats = {
  pace: 70,
  shooting: 70,
  passing: 70,
  dribbling: 70,
  defending: 70,
  stamina: 70,
  reflexes: 30,
  handling: 30,
  positioning: 30,
  kicking: 30,
};

function player(
  id: string,
  pos: Vec2,
  over: Partial<Omit<PlayerState, 'stats'>> & { stats?: Partial<PlayerStats> } = {},
): PlayerState {
  const { stats, ...rest } = over;
  const [team, slot] = id.split('-') as [TeamSide, PlayerState['slot']];
  return {
    id,
    team,
    slot,
    position: slot === 'GK' ? 'GK' : 'MF',
    pos,
    vel: ZERO,
    facing: vec2(1, 0),
    stamina: 100,
    ...rest,
    stats: { ...STATS, ...stats },
  };
}

const ball = (pos: Vec2, z = 0, vel: Vec2 = ZERO): BallState => ({ pos, vel, z, vz: 0 });

describe('dribbleBall — bóng dính chân', () => {
  it('bóng nằm trước mặt cầu thủ, sát chân, chạy cùng vận tốc', () => {
    const p = player('home-P1', vec2(3, 4), { facing: vec2(0, 1), vel: vec2(0, 5) });
    const b = dribbleBall(p);
    expect(b.pos.x).toBeCloseTo(3);
    expect(b.pos.y).toBeGreaterThan(4 + PLAYER_RADIUS);
    expect(length(sub(b.pos, p.pos))).toBeLessThan(controlRadiusFor(1));
    expect(b.vel).toEqual(p.vel);
    expect(b.z).toBe(0);
    expect(b.vz).toBe(0);
  });
});

describe('findCapturer — ai khống chế bóng tự do', () => {
  it('cầu thủ gần nhất trong bán kính khống chế', () => {
    const players = [player('home-P1', vec2(0.9, 0)), player('away-P1', vec2(-0.5, 0))];
    expect(findCapturer(players, ball(ZERO), null)).toBe('away-P1');
  });

  it('ngoài bán kính khống chế thì không ai bắt được', () => {
    const r = controlRadiusFor(STATS.dribbling);
    expect(findCapturer([player('home-P1', vec2(r + 0.05, 0))], ball(ZERO), null)).toBeNull();
  });

  it('bán kính phụ thuộc Rê bóng của từng người', () => {
    const at = vec2((controlRadiusFor(1) + controlRadiusFor(99)) / 2, 0);
    expect(
      findCapturer([player('home-P1', at, { stats: { dribbling: 99 } })], ball(ZERO), null),
    ).toBe('home-P1');
    expect(
      findCapturer([player('home-P1', at, { stats: { dribbling: 1 } })], ball(ZERO), null),
    ).toBeNull();
  });

  it('bóng bay cao quá tầm thì không bắt được', () => {
    const p = player('home-P1', vec2(0.3, 0));
    expect(findCapturer([p], ball(ZERO, CONTROL_HEIGHT + 0.1), null)).toBeNull();
    expect(findCapturer([p], ball(ZERO, CONTROL_HEIGHT - 0.1), null)).toBe('home-P1');
  });

  it('bỏ qua người đang bị khoá chạm bóng (vừa chuyền/sút)', () => {
    const players = [player('home-P1', vec2(0.3, 0)), player('home-P2', vec2(0.8, 0))];
    expect(findCapturer(players, ball(ZERO), 'home-P1')).toBe('home-P2');
  });

  it('hai người cách đều thì người đứng trước trong mảng thắng (tất định)', () => {
    const players = [player('away-P1', vec2(0.5, 0)), player('home-P1', vec2(-0.5, 0))];
    expect(findCapturer(players, ball(ZERO), null)).toBe('away-P1');
  });
});

describe('losesBallOnTurn — mất bóng khi xoay gắt', () => {
  const fast = vec2(TURN_LOSS_MIN_SPEED + 1, 0);

  it('đổi hướng ngược lại khi đang chạy nhanh → mất bóng', () => {
    expect(losesBallOnTurn(player('home-P1', ZERO, { vel: fast }), vec2(-1, 0))).toBe(true);
  });

  it('chạy chậm thì xoay thế nào cũng giữ được bóng', () => {
    const slow = vec2(TURN_LOSS_MIN_SPEED - 0.5, 0);
    expect(losesBallOnTurn(player('home-P1', ZERO, { vel: slow }), vec2(-1, 0))).toBe(false);
  });

  it('không bấm hướng (phanh) hoặc chạy thẳng thì không mất bóng', () => {
    const p = player('home-P1', ZERO, { vel: fast });
    expect(losesBallOnTurn(p, ZERO)).toBe(false);
    expect(losesBallOnTurn(p, vec2(1, 0))).toBe(false);
  });

  it('cùng cú xoay 120°: Rê bóng 99 giữ được, Rê bóng 1 mất bóng', () => {
    const turn120 = vec2(-0.5, Math.sqrt(3) / 2);
    const good = player('home-P1', ZERO, { vel: fast, stats: { dribbling: 99 } });
    const bad = player('home-P1', ZERO, { vel: fast, stats: { dribbling: 1 } });
    expect(losesBallOnTurn(good, turn120)).toBe(false);
    expect(losesBallOnTurn(bad, turn120)).toBe(true);
  });
});

describe('chooseSwitchTarget — đổi người điều khiển', () => {
  const players = [
    player('home-GK', vec2(-1, 0)),
    player('home-P1', vec2(2, 0)),
    player('home-P2', vec2(5, 0)),
    player('away-P1', vec2(0.5, 0)),
  ];

  it('chọn cầu thủ cùng đội gần bóng nhất, bỏ qua thủ môn và đối phương', () => {
    expect(chooseSwitchTarget(players, 'home', ZERO, 'home-P2')).toBe('home-P1');
  });

  it('người đang điều khiển đã gần nhất thì chuyển sang người gần thứ hai', () => {
    expect(chooseSwitchTarget(players, 'home', ZERO, 'home-P1')).toBe('home-P2');
  });

  it('không còn ai khác để đổi thì giữ nguyên', () => {
    const solo = [player('home-GK', vec2(-1, 0)), player('home-P1', vec2(2, 0))];
    expect(chooseSwitchTarget(solo, 'home', ZERO, 'home-P1')).toBe('home-P1');
  });
});

// Người chơi chơi thử 5.9: đối thủ lao về khung thành, bấm S lại ra tiền đạo đứng sau bóng (task 5.17).
describe('chooseDefensiveSwitchTarget — đổi người khi đối thủ dẫn bóng', () => {
  const OWN_GOAL = vec2(-30, 0);
  // Đối thủ dẫn bóng ở x = −10, lao về khung thành nhà (x = −30).
  const carrier = player('away-P5', vec2(-10, 0), { vel: vec2(-6, 0) });
  const defender = player('home-P1', vec2(-17, 1));
  const midfielder = player('home-P3', vec2(-13, 6));
  const forward = player('home-P6', vec2(-8, 0.5));
  const keeper = player('home-GK', vec2(-12, 0));
  const players = [keeper, defender, midfielder, forward, carrier];

  it('chọn người đứng chắn phía trước người dẫn bóng, không chọn tiền đạo bị bỏ lại phía sau', () => {
    expect(chooseDefensiveSwitchTarget(players, 'home', carrier, OWN_GOAL, 'home-P3')).toBe(
      'home-P1',
    );
  });

  it('đang cầm người chắn tốt nhất thì đổi sang người chắn tốt thứ hai, vẫn không ra tiền đạo', () => {
    expect(chooseDefensiveSwitchTarget(players, 'home', carrier, OWN_GOAL, 'home-P1')).toBe(
      'home-P3',
    );
  });

  it('không chọn thủ môn', () => {
    expect(chooseDefensiveSwitchTarget(players, 'home', carrier, OWN_GOAL, 'home-P6')).not.toBe(
      'home-GK',
    );
  });

  it('cả đội đều đứng sau bóng thì chọn người gần điểm chắn nhất', () => {
    const chasers = [
      player('home-P1', vec2(-4, 2)),
      player('home-P2', vec2(2, 0)),
      player('home-P3', vec2(-6, -1)),
      carrier,
    ];
    expect(chooseDefensiveSwitchTarget(chasers, 'home', carrier, OWN_GOAL, 'home-P2')).toBe(
      'home-P3',
    );
  });

  it('không còn ai khác để đổi thì giữ nguyên', () => {
    const solo = [keeper, defender, carrier];
    expect(chooseDefensiveSwitchTarget(solo, 'home', carrier, OWN_GOAL, 'home-P1')).toBe('home-P1');
  });
});

it('bóng dính chân luôn nằm trong bán kính khống chế của chính người dẫn', () => {
  const p = player('home-P1', ZERO, { stats: { dribbling: 1 } });
  expect(findCapturer([p], dribbleBall(p), null)).toBe('home-P1');
});

describe('controlRadiusAt / miscontrolChance — bóng nhanh khó khống chế', () => {
  it('bóng chậm giữ nguyên bán kính; bóng rất nhanh chỉ còn CONTROL_FAST_RADIUS_MULT', () => {
    const r = controlRadiusFor(70);
    expect(controlRadiusAt(70, CONTROL_SPEED_RANGE[0])).toBe(r);
    expect(controlRadiusAt(70, 40)).toBeCloseTo(r * CONTROL_FAST_RADIUS_MULT);
    expect(controlRadiusAt(70, 18)).toBeLessThan(r);
  });

  it('bóng lao nhanh lướt ngang (0,7 m) không dính chân; bóng chậm cùng chỗ thì dính', () => {
    const p = player('home-P1', vec2(0, 0.7));
    expect(findCapturer([p], ball(ZERO, 0, vec2(28, 0)), null)).toBeNull();
    expect(findCapturer([p], ball(ZERO, 0, vec2(5, 0)), null)).toBe('home-P1');
  });

  it('tính tốc độ so với cầu thủ: chạy cùng chiều bóng thì dễ khống chế hơn', () => {
    const still = player('home-P1', vec2(0, 0.7));
    const running = player('home-P1', vec2(0, 0.7), { vel: vec2(8, 0) });
    const b = ball(ZERO, 0, vec2(20, 0));
    expect(findCapturer([still], b, null)).toBeNull();
    expect(findCapturer([running], b, null)).toBe('home-P1');
  });

  it('khống chế hỏng: 0 khi bóng chậm, tăng theo tốc độ, Rê bóng cao ít hỏng hơn', () => {
    expect(miscontrolChance(70, MISCONTROL_SPEED_RANGE[0])).toBe(0);
    expect(miscontrolChance(70, 20)).toBeGreaterThan(0);
    expect(miscontrolChance(99, 30)).toBeLessThan(miscontrolChance(1, 30));
  });
});

describe('bodyBlock — bóng đập vào thân người', () => {
  const wallMan = player('away-P1', vec2(0, 0));
  const shot = (z: number, vx = 25): [BallState, BallState] => [
    { pos: vec2(-0.3, 0), vel: vec2(vx, 0), z, vz: 0 },
    { pos: vec2(0.1, 0), vel: vec2(vx, 0), z, vz: 0 },
  ];

  it('bóng thấp lao vào người thì bật ngược ra, mất tốc, nằm ngoài thân', () => {
    const [from, to] = shot(0.3);
    const hit = bodyBlock([wallMan], from, to, null)!;
    expect(hit.player.id).toBe('away-P1');
    expect(hit.ball.vel.x).toBeLessThan(0);
    expect(length(hit.ball.vel)).toBeLessThan(25 * 0.5);
    expect(length(sub(hit.ball.pos, wallMan.pos))).toBeGreaterThanOrEqual(0.5);
  });

  it('bóng vọt qua đầu, thủ môn, người bị khoá, bóng bay ra xa, bóng chậm: không va', () => {
    expect(bodyBlock([wallMan], ...shot(BODY_HEIGHT), null)).toBeNull();
    expect(bodyBlock([player('away-GK', vec2(0, 0))], ...shot(0.3), null)).toBeNull();
    expect(bodyBlock([wallMan], ...shot(0.3), 'away-P1')).toBeNull();
    expect(bodyBlock([wallMan], ...shot(0.3, -25), null)).toBeNull();
    expect(bodyBlock([wallMan], ...shot(0.3, 1), null)).toBeNull();
  });

  it('bóng cực nhanh không xuyên qua thân trong một tick', () => {
    const from: BallState = { pos: vec2(-0.4, 0.2), vel: vec2(35, 0), z: 0, vz: 0 };
    const to: BallState = { ...from, pos: vec2(0.2, 0.2) };
    expect(bodyBlock([wallMan], from, to, null)).not.toBeNull();
  });
});
