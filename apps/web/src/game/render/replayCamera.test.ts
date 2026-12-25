import { describe, expect, it } from 'vitest';
import {
  HALF_LENGTH,
  HALF_WIDTH,
  cpuEasyTeam,
  createMatch,
  starterLikeTeam,
  type MatchState,
} from '@pitch/sim';
import {
  REPLAY_CAMERA_MODES,
  REPLAY_CAM_MIN_Y,
  advanceReplay,
  clampReplayCamera,
  isInsideGoalNet,
  nextReplayCamera,
  replayCamera,
  replayCameraModeForKey,
  startReplay,
} from './replay';

const base = createMatch({ home: starterLikeTeam, away: cpuEasyTeam, difficulty: 'easy', seed: 1 });
const at = (tick: number): MatchState => ({ ...base, tick });

describe('3 góc camera phát lại (F16)', () => {
  it('cả 3 góc đặt ở 3 vị trí khác nhau rõ rệt', () => {
    const ball = { x: HALF_LENGTH - 6, y: 2 };
    const positions = REPLAY_CAMERA_MODES.map((mode) => replayCamera(null, ball, 1, 1 / 60, mode));
    expect(positions[0]!.pos.y).toBeGreaterThan(positions[2]!.pos.y); // broadcast cao hơn follow_ball
    expect(positions[1]!.pos.x).toBeGreaterThan(HALF_LENGTH); // behind_goal đứng sau khung thành
    expect(positions[2]!.pos.x).toBeLessThan(ball.x); // follow_ball đứng phía trước bóng
  });

  it('không chui qua lưới hay xuống dưới sân trên lưới vị trí bóng và bóng cao', () => {
    const xs = [-HALF_LENGTH - 1, -HALF_LENGTH, -HALF_LENGTH + 2, 0, HALF_LENGTH - 2, HALF_LENGTH, HALF_LENGTH + 1];
    const ys = [-HALF_WIDTH, -4, 0, 4, HALF_WIDTH];
    const zs = [0, 1.5, 4, 10];
    for (const side of [1, -1] as const) {
      for (const mode of REPLAY_CAMERA_MODES) {
        for (const x of xs) {
          for (const y of ys) {
            for (const z of zs) {
              const cam = replayCamera(null, { x, y }, side, 1 / 60, mode, z);
              expect(cam.pos.y, `${mode} (${x},${y},${z})`).toBeGreaterThanOrEqual(
                REPLAY_CAM_MIN_Y,
              );
              expect(isInsideGoalNet(cam.pos), `${mode} lọt lưới tại ${JSON.stringify(cam.pos)}`).toBe(
                false,
              );
            }
          }
        }
      }
    }
  });

  it('clampReplayCamera nâng camera nếu bị đặt dưới sân hoặc trong hộp lưới', () => {
    const under = clampReplayCamera({
      pos: { x: 0, y: -3, z: 0 },
      look: { x: 0, y: -1, z: 0 },
    });
    expect(under.pos.y).toBe(REPLAY_CAM_MIN_Y);
    expect(under.look.y).toBeGreaterThanOrEqual(0.2);

    const inside = clampReplayCamera({
      pos: { x: HALF_LENGTH + 0.5, y: 1.1, z: 0 },
      look: { x: HALF_LENGTH, y: 0.5, z: 0 },
    });
    expect(isInsideGoalNet(inside.pos)).toBe(false);
    expect(inside.pos.y).toBeGreaterThan(2);
  });

  it('nextReplayCamera xoay vòng đủ 3 góc; phím 1/2/3 chọn đúng góc', () => {
    expect(nextReplayCamera('broadcast')).toBe('behind_goal');
    expect(nextReplayCamera('behind_goal')).toBe('follow_ball');
    expect(nextReplayCamera('follow_ball')).toBe('broadcast');

    expect(replayCameraModeForKey('Digit1')).toBe('broadcast');
    expect(replayCameraModeForKey('Digit2')).toBe('behind_goal');
    expect(replayCameraModeForKey('Digit3')).toBe('follow_ball');
    expect(replayCameraModeForKey('KeyX')).toBeNull();
  });

  it('startReplay với goalIndex = -1 không bao giờ bật crossedGoal', () => {
    let r = startReplay(
      Array.from({ length: 40 }, (_, i) => at(i)),
      1,
      -1,
    );
    let hits = 0;
    for (let i = 0; i < 500 && !r.done; i++) {
      r = advanceReplay(r, 1 / 60);
      if (r.crossedGoal) hits++;
    }
    expect(r.done).toBe(true);
    expect(hits).toBe(0);
  });
});
