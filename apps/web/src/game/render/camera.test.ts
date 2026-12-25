import { describe, expect, it } from 'vitest';
import { HALF_LENGTH, HALF_WIDTH } from '@pitch/sim';
import type { Restart } from '@pitch/sim';
import {
  CAMERA_X_LIMIT,
  blendCamera,
  celebrationCamera,
  followCamera,
  initialCamera,
  penaltyBlockers,
  penaltyCamera,
  setPieceAim,
  setPieceCamera,
  flipCamera,
  toWorld,
} from './camera';

describe('setPieceAim', () => {
  const restart = (over: Partial<Restart>): Restart => ({
    type: 'free_kick',
    team: 'home',
    spot: { x: 20, y: 5 },
    takerId: 'h9',
    startTick: 0,
    readyTick: 0,
    ...over,
  });
  const state = (r: Restart | null, autopilot = false) => ({
    restart: r,
    half: 1 as const,
    autopilot,
  });

  it('chỉ dùng cho đá phạt/phạt đền/phạt góc/phát bóng của đội người chơi', () => {
    for (const type of ['free_kick', 'penalty', 'corner', 'goal_kick'] as const) {
      expect(setPieceAim(state(restart({ type })))).not.toBeNull();
    }
    expect(setPieceAim(state(restart({ type: 'throw_in' })))).toBeNull();
    expect(setPieceAim(state(restart({ type: 'kickoff' })))).toBeNull();
    expect(setPieceAim(state(restart({ team: 'away' })))).toBeNull();
    expect(setPieceAim(state(restart({}), true))).toBeNull();
    expect(setPieceAim(state(null))).toBeNull();
  });

  it('theo hướng ngắm người chơi đã xoay', () => {
    const aim = { x: 0.6, y: 0.8 };
    expect(setPieceAim(state(restart({ aim })))?.aim).toEqual(aim);
  });
});

describe('setPieceCamera', () => {
  it('đứng sau bóng ngược hướng ngắm, thấp, nhìn về phía trước', () => {
    const cam = setPieceCamera({ x: 20, y: 5 }, { x: 1, y: 0 });
    expect(cam.pos.x).toBeLessThan(20);
    expect(cam.pos.z).toBeCloseTo(5);
    expect(cam.pos.y).toBeLessThan(4);
    expect(cam.look.x).toBeGreaterThan(20);
  });

  it('quả bóng nằm trong 2/3 nửa dưới khung hình (FOV dọc 38°), không bị cắt hay che bởi HUD', () => {
    const cam = setPieceCamera({ x: 20, y: 5 }, { x: 1, y: 0 });
    const ball = { x: 20, y: 0.11, z: 5 };
    const toBall = Math.atan2(cam.pos.y - ball.y, ball.x - cam.pos.x);
    const pitch = Math.atan2(cam.pos.y - cam.look.y, cam.look.x - cam.pos.x);
    const half = (19 * Math.PI) / 180;
    expect(Math.tan(toBall - pitch) / Math.tan(half)).toBeLessThan(0.67);
  });

  it('blendCamera: 0 và 1 trả đúng hai đầu', () => {
    const a = initialCamera();
    const b = setPieceCamera({ x: 20, y: 5 }, { x: 1, y: 0 });
    expect(blendCamera(a, b, 0)).toEqual(a);
    expect(blendCamera(a, b, 1)).toEqual(b);
  });
});

describe('toWorld', () => {
  it('sim x → x, độ cao → y, sim y → z (phía người xem là +z)', () => {
    expect(toWorld({ x: 3, y: -4 })).toEqual({ x: 3, y: 0, z: -4 });
    expect(toWorld({ x: 3, y: -4 }, 1.5)).toEqual({ x: 3, y: 1.5, z: -4 });
  });
});

describe('followCamera', () => {
  const settle = (ball: { x: number; y: number }) => {
    let cam = initialCamera();
    for (let i = 0; i < 600; i++) cam = followCamera(cam, ball, 1 / 60);
    return cam;
  };

  it('bám theo bóng dọc sân, camera đứng ngoài đường biên gần (phía +z) và trên cao', () => {
    const cam = settle({ x: 10, y: 0 });
    expect(cam.look.x).toBeCloseTo(10, 1);
    expect(cam.pos.x).toBeCloseTo(10, 1);
    expect(cam.pos.z).toBeGreaterThan(HALF_WIDTH);
    expect(cam.pos.y).toBeGreaterThan(5);
  });

  it('không chạy quá hai đầu sân', () => {
    expect(settle({ x: HALF_LENGTH, y: 0 }).look.x).toBeCloseTo(CAMERA_X_LIMIT, 1);
    expect(settle({ x: -HALF_LENGTH, y: 0 }).look.x).toBeCloseTo(-CAMERA_X_LIMIT, 1);
  });

  it('bóng sang phía xa thì điểm nhìn lùi theo nhưng ít hơn bóng (giữ góc truyền hình)', () => {
    const far = settle({ x: 0, y: -HALF_WIDTH });
    expect(far.look.z).toBeLessThan(0);
    expect(far.look.z).toBeGreaterThan(-HALF_WIDTH);
  });

  it('đi mượt: một khung hình chỉ dịch một phần quãng đường, không vượt quá đích', () => {
    const cam = followCamera(initialCamera(), { x: 20, y: 0 }, 1 / 60);
    expect(cam.look.x).toBeGreaterThan(0);
    expect(cam.look.x).toBeLessThan(5);
  });
});

describe('flipCamera', () => {
  it('quay 180° quanh điểm nhìn: vẫn nhìn đúng chỗ, đứng phía đối diện', () => {
    const cam = { pos: { x: 30, y: 20, z: 40 }, look: { x: 35, y: 0, z: 2 } };
    const f = flipCamera(cam);
    expect(f.look).toEqual(cam.look);
    expect(f.pos).toEqual({ x: 40, y: 20, z: -36 });
  });
});

describe('phạt đền', () => {
  const pen = {
    type: 'penalty',
    team: 'away',
    spot: { x: 22, y: 0 },
    takerId: 'a9',
    startTick: 0,
    readyTick: 0,
  } as Restart;

  it('dùng góc phạt đền cho cả đội khách và khi autopilot', () => {
    const r = setPieceAim({ restart: pen, half: 1, autopilot: true });
    expect(r).toMatchObject({ type: 'penalty' });
    expect(r?.aim.x).toBeCloseTo(-1); // đội khách hiệp 1 đá về x âm
  });

  it('camera sau lưng, cao 3–4 m, lệch ngang, nhìn vào khung', () => {
    const cam = penaltyCamera({ x: 22, y: 0 }, { x: 1, y: 0 });
    expect(cam.pos.x).toBeLessThan(22);
    expect(cam.pos.y).toBeGreaterThanOrEqual(3);
    expect(cam.pos.y).toBeLessThanOrEqual(4);
    expect(Math.abs(cam.pos.z)).toBeGreaterThan(1);
    expect(cam.look.x).toBeCloseTo(HALF_LENGTH);
  });

  it('ẩn người đứng trên đường nhìn, giữ người sút và thủ môn', () => {
    const cam = penaltyCamera({ x: 22, y: 0 }, { x: 1, y: 0 });
    const onLine = { x: (cam.pos.x + cam.look.x) / 2, y: (cam.pos.z + cam.look.z) / 2 };
    const players = [
      { id: 'block', pos: onLine, position: 'MF' as const },
      { id: 'taker', pos: onLine, position: 'FW' as const },
      { id: 'gk', pos: onLine, position: 'GK' as const },
      { id: 'far', pos: { x: 30, y: -15 }, position: 'DF' as const },
    ];
    expect([...penaltyBlockers(cam, players, 'taker')]).toEqual(['block']);
  });
});

describe('celebrationCamera (F17)', () => {
  it('đứng trước mặt, phía khán đài người xem; sát biên thì đổi phía; luôn trong sân', () => {
    const mid = { x: 10, y: 0 };
    expect(celebrationCamera(mid, { x: 1, y: 0 }, 1).pos.z).toBeGreaterThan(0);
    expect(celebrationCamera(mid, { x: 1, y: 0 }, -1).pos.z).toBeLessThan(0);
    expect(celebrationCamera(mid, { x: 1, y: 0 }, 1).pos.x).toBeGreaterThan(mid.x);
    for (const side of [1, -1] as const)
      for (const y of [-HALF_WIDTH, -10, 0, 10, HALF_WIDTH])
        for (const x of [-HALF_LENGTH, 0, HALF_LENGTH]) {
          const { pos } = celebrationCamera({ x, y }, { x: Math.sign(x), y: 0 }, side);
          expect(Math.abs(pos.x)).toBeLessThan(HALF_LENGTH);
          expect(Math.abs(pos.z)).toBeLessThanOrEqual(HALF_WIDTH);
        }
  });
});
