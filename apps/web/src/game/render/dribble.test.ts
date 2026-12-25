import { describe, expect, it } from 'vitest';
import { CarriedBall, LEG_CLEARANCE, legPush, type CarryInput, type Foot } from './dribble';

const DT = 1 / 60;
const PERIOD = 0.6;
const AHEAD = 0.6;

/** Clip chạy giả: chân trái vung tới ở 0 s, chân phải ở nửa chu kỳ. */
function clip() {
  let t = 0.1;
  const contact = (minSec: number, foot: Foot | null) => {
    const all = (['left', 'right'] as const)
      .filter((f) => !foot || f === foot)
      .map((f) => {
        let sec = (f === 'left' ? 0 : PERIOD / 2) - t;
        while (sec < minSec) sec += PERIOD;
        return { foot: f, sec, ahead: AHEAD, side: 0 };
      });
    return all.sort((a, b) => a.sec - b.sec)[0]!;
  };
  return { contact, tick: () => (t = (t + DT) % PERIOD), toContact: () => contact(0, null).sec };
}
const input = (over: Partial<CarryInput>): CarryInput => ({
  heading: { x: 1, y: 0 },
  speed: 6,
  push: null,
  contact: () => null,
  ...over,
});
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe('CarriedBall — nhịp chạm bóng theo bước chân (F19)', () => {
  it('chạy thẳng: bóng ở mũi chân đúng lúc chân vung tới, giữa hai lần chạm thì lăn ra xa', () => {
    const c = clip();
    const inp = input({ contact: c.contact });
    const ball = new CarriedBall({ x: AHEAD, y: 0 }, { x: 0, y: 0 }, inp);
    let far = 0;
    let touches = 0;
    for (let i = 0; i < 180; i++) {
      const rel = ball.step(DT, inp);
      c.tick();
      far = Math.max(far, rel.x);
      if (i > 60 && c.toContact() < DT) {
        touches++;
        expect(Math.abs(rel.x - AHEAD)).toBeLessThan(0.12);
      }
    }
    expect(touches).toBeGreaterThan(4);
    expect(far).toBeGreaterThan(AHEAD + 0.2);
  });

  it('bấm ngược: bóng ở trước chân tới khi thân quay, rồi sang hướng mới mà không nhảy', () => {
    const c = clip();
    const push = { startTick: 5, dir: { x: -1, y: 0 } };
    const start = input({ contact: c.contact });
    const ball = new CarriedBall({ x: AHEAD, y: 0 }, { x: 0, y: 0 }, start);
    let prev = ball.step(DT, start);
    let h = 0;
    for (let i = 0; i < 120; i++) {
      if (i > 30) h += (Math.PI - h) * 12 * DT;
      const heading = { x: Math.cos(h), y: Math.sin(h) };
      const rel = ball.step(DT, input({ contact: c.contact, push, heading }));
      c.tick();
      if (i <= 30) expect(rel.x).toBeGreaterThan(0.4);
      expect(dist(rel, prev)).toBeLessThan(0.2);
      prev = rel;
    }
    expect(prev.x).toBeLessThan(-0.4);
  });

  it('clip không có nhịp chân (đứng): bóng về nằm yên trước mặt; dt = 0 thì đứng yên', () => {
    const inp = input({ speed: 0 });
    const ball = new CarriedBall({ x: 1, y: 0.6 }, { x: -4, y: 0 }, inp);
    let rel = { x: 0, y: 0 };
    for (let i = 0; i < 90; i++) rel = ball.step(DT, inp);
    expect(rel.x).toBeCloseTo(0.61, 1);
    expect(rel.y).toBeCloseTo(0, 2);
    expect(ball.step(0, inp)).toEqual(rel);
  });
});

describe('legPush — bóng đang dẫn không đi xuyên chân người khác (F19)', () => {
  it('đẩy bóng ra tới đúng khoảng hở; ở xa thì không đụng tới', () => {
    const ball = { x: 0.1, y: 0 };
    const d = legPush(ball, [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ]);
    expect(ball.x + d.x).toBeCloseTo(LEG_CLEARANCE);
    expect(legPush({ x: 1, y: 0 }, [{ x: 0, y: 0 }])).toEqual({ x: 0, y: 0 });
  });
});
