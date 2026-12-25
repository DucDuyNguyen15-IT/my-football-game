import { describe, expect, it } from 'vitest';
import { vec2 } from '../math/vec2';
import { HALF_LENGTH } from '../pitch';
import { seedRng } from '../rng';
import type { BallState, PlayerState } from '../types';
import { HEADER_MAX_Z, headerKick, keeperClaim, tryHeader } from './header';

// Đội nhà hiệp 1 tấn công về +x.
const player = (id: string, x: number, position = 'FW', team = 'home'): PlayerState =>
  ({
    id,
    team,
    position,
    pos: vec2(x, 0),
    vel: vec2(0, 0),
    facing: vec2(1, 0),
    stamina: 100,
    stats: { shooting: 70, passing: 70, dribbling: 70 },
  }) as PlayerState;
const ball = (x: number, z: number): BallState => ({
  pos: vec2(x, 0.3),
  vel: vec2(0, -8),
  z,
  vz: -2,
});
const all = () => true;

describe('đánh đầu', () => {
  it('trong vòng cấm đối phương: đánh đầu về khung thành, tính là cú sút', () => {
    const x = HALF_LENGTH - 8;
    const h = tryHeader([player('a', x)], ball(x, 1.8), 1, all, seedRng(1))!;
    expect(h.shot).toBe(true);
    expect(h.ball.vel.x).toBeGreaterThan(5);
    expect(h.ball.z).toBe(1.8);
  });

  it('(b) giữa sân có đồng đội trống phía trước: đánh đầu chuyền về phía người đó', () => {
    const mate = { ...player('b', 7), pos: vec2(7, 4) };
    const h = tryHeader([player('a', 0), mate], ball(0, 1.6), 1, all, seedRng(2))!;
    expect(h.header.id).toBe('a');
    expect(h.shot).toBe(false);
    expect(h.ball.vel.x).toBeGreaterThan(5);
    expect(h.ball.vel.y).toBeGreaterThan(1);
  });

  it('(c) trong vòng cấm nhà: đánh đầu phá lên dù không có đồng đội', () => {
    const x = -HALF_LENGTH + 8;
    const h = tryHeader([player('a', x, 'DF')], ball(x, 1.6), 1, all, seedRng(2))!;
    expect(h.shot).toBe(false);
    expect(h.ball.vel.x).toBeGreaterThan(5);
  });

  it('còn lại không đánh đầu: không đồng đội, đồng đội ở sau / quá xa / bị kèm', () => {
    const a = player('a', 0);
    const b = ball(0, 1.6);
    const foe = player('foe', 8, 'DF', 'away');
    for (const others of [[], [player('b', -7)], [player('b', 20)], [player('b', 7), foe]]) {
      expect(tryHeader([a, ...others], b, 1, (p) => p.id === 'a', seedRng(2))).toBeNull();
    }
  });

  it('người chơi: đánh đầu theo hướng mũi tên bấm', () => {
    const back = headerKick(player('a', 0), ball(0, 1.6), 1, seedRng(2), {
      power: 0.5,
      aimY: 0,
      dir: vec2(-1, 0),
    })!;
    expect(back.ball.vel.x).toBeLessThan(-5);
  });

  it('người chơi: chuyền nhanh hơn khi nạp đầy lực; sút về điểm nhắm theo lực', () => {
    const slow = headerKick(player('a', 0), ball(0, 1.6), 1, seedRng(2), {
      power: 0.3,
      aimY: 0,
      dir: null,
    })!;
    const fast = headerKick(player('a', 0), ball(0, 1.6), 1, seedRng(2), {
      power: 1,
      aimY: 0,
      dir: null,
    })!;
    expect(Math.hypot(fast.ball.vel.x, fast.ball.vel.y)).toBeGreaterThan(
      Math.hypot(slow.ball.vel.x, slow.ball.vel.y) * 1.5,
    );
    const x = HALF_LENGTH - 8;
    const weak = headerKick(player('a', x), ball(x, 1.8), 1, seedRng(1), {
      power: 0.3,
      aimY: 0,
      dir: null,
    })!;
    const hard = headerKick(player('a', x), ball(x, 1.8), 1, seedRng(1), {
      power: 1,
      aimY: 0,
      dir: null,
    })!;
    expect(hard.shot).toBe(true);
    expect(hard.ball.vel.x).toBeGreaterThan(weak.ball.vel.x);
  });

  it('người gần bóng nhất đánh đầu; bóng thấp, quá cao hoặc ngoài tầm thì không ai', () => {
    const near = player('near', 0.3);
    const x = HALF_LENGTH - 8;
    const h = tryHeader(
      [player('far', x - 0.8), player('near', x + 0.3)],
      ball(x, 1.6),
      1,
      all,
      seedRng(3),
    )!;
    expect(h.header.id).toBe('near');
    expect(tryHeader([near], ball(0, 0.8), 1, all, seedRng(3))).toBeNull();
    expect(tryHeader([near], ball(0, HEADER_MAX_Z + 0.1), 1, all, seedRng(3))).toBeNull();
    expect(tryHeader([player('a', 3)], ball(0, 1.6), 1, all, seedRng(3))).toBeNull();
    expect(tryHeader([player('gk', 0, 'GK')], ball(0, 1.6), 1, all, seedRng(3))).toBeNull();
  });

  it('thủ môn bắt bóng bổng trong vòng cấm nhà, ngoài vòng cấm hoặc bị cấm tay thì không', () => {
    const gk = player('gk', -HALF_LENGTH + 4, 'GK');
    expect(keeperClaim([gk], ball(-HALF_LENGTH + 4.5, 1.8), 1, null, null)?.id).toBe('gk');
    expect(keeperClaim([gk], ball(-HALF_LENGTH + 4.5, 1.8), 1, null, 'home')).toBeNull();
    const out = player('gk', -HALF_LENGTH + 25, 'GK');
    expect(keeperClaim([out], ball(-HALF_LENGTH + 25, 1.8), 1, null, null)).toBeNull();
  });
});
