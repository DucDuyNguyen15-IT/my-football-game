import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlayerPanel, Scoreboard, ShootoutPanel, StoppageBoard, SubBoard } from './MatchHud';
import type { HudSnapshot } from './hud';
import { MemoryRouter } from 'react-router';
import { vi as viDict } from '../../i18n/vi';
import { DEFAULT_GRAPHICS } from '../../game/render/quality';
import {
  GraphicsPanel,
  HalfTimeScreen,
  PauseMenu,
  ResultScreen,
  isUnsavedResult,
  SubstitutionPanel,
  type PauseSubs,
  type RewardStatus,
} from './screens';

const hud = (over: Partial<HudSnapshot> = {}): HudSnapshot => ({
  score: { home: 2, away: 1 },
  half: 2,
  clock: "67'",
  stoppage: null,
  phase: 'play',
  controlled: { id: 'home-P5', number: 6, position: 'FW', stamina: 42 },
  bookings: [],
  shots: { home: 5, away: 3 },
  shotsOnTarget: { home: 3, away: 1 },
  possession: { home: 58, away: 42 },
  goals: [],
  foulRestart: null,
  ballDead: false,
  subWindow: 'closed',
  subsLeft: 3,
  substitutions: [],
  shootout: null,
  halfTimeReady: false,
  ...over,
});

describe('Scoreboard', () => {
  it('hiện tỉ số, hiệp và phút', () => {
    const html = renderToStaticMarkup(<Scoreboard hud={hud()} />);
    expect(html).toContain('Nhà 2, Khách 1');
    expect(html).toContain('H2');
    expect(html).toContain('67&#x27;');
  });

  it('bù giờ hiện dạng 90+2', () => {
    const html = renderToStaticMarkup(<Scoreboard hud={hud({ clock: "90+2'" })} />);
    expect(html).toContain('90+2&#x27;');
  });

  it('đang bù giờ: giữ "+N" nhỏ cạnh đồng hồ và đọc trong nhãn', () => {
    const html = renderToStaticMarkup(<Scoreboard hud={hud({ clock: "90+1'", stoppage: 3 })} />);
    expect(html).toMatch(/hud-score__added[^>]*>\+3</);
    expect(html).toContain('bù giờ 3 phút');
    expect(renderToStaticMarkup(<Scoreboard hud={hud()} />)).not.toContain('hud-score__added');
  });
});

describe('StoppageBoard', () => {
  it('lúc bắt đầu bù giờ: bảng "+N" nổi bật và vùng aria-live đọc "Bù giờ N phút"', () => {
    const html = renderToStaticMarkup(<StoppageBoard minutes={2} show />);
    expect(html).toMatch(/aria-live="polite"[^>]*>Bù giờ 2 phút</);
    expect(html).toMatch(/stoppage-board__num[^>]*>\+2</);
  });

  it('sau vài giây: bảng ẩn, vùng aria-live giữ nguyên câu (không đọc lại)', () => {
    const html = renderToStaticMarkup(<StoppageBoard minutes={2} show={false} />);
    expect(html).toContain('Bù giờ 2 phút');
    expect(html).not.toContain('stoppage-board');
  });

  it('chưa bù giờ: vùng aria-live rỗng, không có bảng', () => {
    const html = renderToStaticMarkup(<StoppageBoard minutes={null} show />);
    expect(html).toMatch(/aria-live="polite"[^>]*><\/span>/);
    expect(html).not.toContain('stoppage-board');
  });
});

describe('PlayerPanel', () => {
  it('thanh thể lực vàng khi < 50%', () => {
    const html = renderToStaticMarkup(<PlayerPanel controlled={hud().controlled} />);
    expect(html).toContain('hud-stamina--low');
    expect(html).toContain('42%');
    expect(html).toContain('aria-valuenow="42"');
  });

  it('không có người điều khiển thì không vẽ', () => {
    expect(renderToStaticMarkup(<PlayerPanel controlled={null} />)).toBe('');
  });
});

describe('menu thay người', () => {
  const subs = (allowed: boolean): PauseSubs => ({
    allowed,
    left: 2,
    options: {
      onPitch: [{ id: 'home-P2', number: 3, position: 'DF', stamina: 25 }],
      bench: [{ slot: 'B1', number: 8, position: 'DF' }],
    },
    onSubstitute: () => {},
  });
  const noop = () => {};

  it('bóng sống: nút thay người vẫn bật, gợi ý thay khi bóng ra ngoài cuộc', () => {
    const html = renderToStaticMarkup(
      <PauseMenu
        hud={hud()}
        graphics={DEFAULT_GRAPHICS}
        onGraphics={noop}
        onResume={noop}
        onQuit={noop}
        subs={subs(true)}
      />,
    );
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Thay người/);
    expect(html).toContain('Sẽ thay khi bóng ra ngoài cuộc');
    expect(html).toContain('Tạm dừng · H2 67');
  });

  it('chờ phạt đền: gợi ý đúng lý do thay vì "chỉ thay khi bóng chết"', () => {
    const html = renderToStaticMarkup(
      <PauseMenu
        hud={hud()}
        graphics={DEFAULT_GRAPHICS}
        onGraphics={noop}
        onResume={noop}
        onQuit={noop}
        subs={{ ...subs(false), penaltyPending: true }}
      />,
    );
    expect(html).toContain('Không thay người lúc chờ phạt đền / luân lưu.');
    expect(html).not.toContain('Chỉ thay người khi bóng chết');
  });

  it('bóng chết: nút thay người bật', () => {
    const html = renderToStaticMarkup(
      <PauseMenu
        hud={hud()}
        graphics={DEFAULT_GRAPHICS}
        onGraphics={noop}
        onResume={noop}
        onQuit={noop}
        subs={subs(true)}
      />,
    );
    expect(html).not.toMatch(/disabled=""[^>]*>Thay người/);
  });

  it('panel liệt kê người ra (kèm thể lực) và người vào, chưa chọn thì không xác nhận được', () => {
    const html = renderToStaticMarkup(<SubstitutionPanel subs={subs(true)} />);
    expect(html).toContain('25%');
    expect(html).toContain('100%');
    expect(html).toContain('Còn 2 lượt');
    expect(html).toContain('hud-stamina--critical');
    expect(html).toContain('hud-stamina--ok');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Thay người<\/button>/);
  });

  it('panel hiển thị miniface SVG, tên ngắn, OVR và đủ 3 mốc màu thanh thể lực', () => {
    const html = renderToStaticMarkup(
      <SubstitutionPanel
        subs={{
          allowed: true,
          left: 3,
          onSubstitute: () => {},
          options: {
            onPitch: [
              {
                id: 'home-GK',
                number: 1,
                position: 'GK',
                stamina: 85,
                cardId: '1',
                name: 'Sigar Lundvall',
                shortName: 'Lundvall',
                avatarSeed: 'cd681195',
                rarity: 'gold',
                ovr: 78,
              },
              {
                id: 'home-P1',
                number: 2,
                position: 'DF',
                stamina: 40,
                cardId: '2',
                name: 'Mamassa Okeyaté',
                shortName: 'Okeyaté',
                avatarSeed: '10d062c0',
                rarity: 'silver',
                ovr: 71,
              },
              {
                id: 'home-P2',
                number: 3,
                position: 'FW',
                stamina: 20,
                cardId: '3',
                name: 'Rafinho Duarte',
                shortName: 'Duarte',
                avatarSeed: 'a1b2c3d4',
                rarity: 'legend',
                ovr: 86,
              },
            ],
            bench: [
              {
                slot: 'B1',
                number: 8,
                position: 'MF',
                stamina: 100,
                cardId: '4',
                name: 'Halar Vikby',
                shortName: 'Vikby',
                avatarSeed: 'a28ce7b2',
                rarity: 'bronze',
                ovr: 62,
              },
            ],
          },
        }}
      />,
    );
    expect(html).toContain('class="avatar"');
    expect(html).toContain('r-gold');
    expect(html).toContain('r-legend');
    expect(html).toContain('Lundvall');
    expect(html).toContain('Okeyaté');
    expect(html).toContain('Duarte');
    expect(html).toContain('Vikby');
    expect(html).toContain('title="Sigar Lundvall"');
    expect(html).toContain('>78<');
    expect(html).toContain('>62<');
    expect(html).toContain('hud-stamina--ok');
    expect(html).toContain('hud-stamina--low');
    expect(html).toContain('hud-stamina--critical');
    expect(html).toContain('aria-valuenow="85"');
    expect(html).toContain('aria-valuenow="40"');
    expect(html).toContain('aria-valuenow="20"');
    expect(html).toContain('aria-valuenow="100"');
  });
});

describe('Scoreboard khi luân lưu', () => {
  const so = { home: [true, false], away: [true], turn: 'away' as const };

  it('thay đồng hồ bằng tỉ số luân lưu', () => {
    const html = renderToStaticMarkup(<Scoreboard hud={hud({ shootout: so })} />);
    expect(html).toMatch(/Luân lưu <b class="num">1–1<\/b>/);
    expect(html).not.toContain('H2');
  });

  it('bảng luân lưu: chấm trúng/trượt/chưa sút, lượt đang đá', () => {
    const html = renderToStaticMarkup(<ShootoutPanel shootout={so} />);
    expect(html.match(/class="dot hit"/g)).toHaveLength(2);
    expect(html.match(/class="dot miss"/g)).toHaveLength(1);
    expect(html.match(/class="dot"/g)).toHaveLength(7);
    expect(html).toContain('Lượt 2/5 · Khách sút');
  });
});

describe('isUnsavedResult', () => {
  it('đang nộp hoặc lỗi còn gửi lại được → chưa lưu; đã nộp hoặc bị từ chối hẳn → không chặn rời màn', () => {
    expect(isUnsavedResult({ kind: 'pending' })).toBe(true);
    expect(isUnsavedResult({ kind: 'error', message: 'x', retryable: true })).toBe(true);
    expect(isUnsavedResult({ kind: 'error', message: 'x', retryable: false })).toBe(false);
    expect(isUnsavedResult({ kind: 'done', reward: 50, balance: 150 })).toBe(false);
  });
});

describe('ResultScreen', () => {
  const result = (reward: RewardStatus) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <ResultScreen
          hud={hud({ score: { home: 2, away: 0 }, phase: 'full_time' })}
          difficulty="hard"
          matches={{ today: 4, limit: 15 }}
          reward={reward}
          onRetryReward={() => {}}
          onRematch={() => {}}
        />
      </MemoryRouter>,
    );

  it('hiện xu nhận từ server; hết lượt thưởng; lỗi mạng cho gửi lại', () => {
    expect(result({ kind: 'pending' })).toContain('Đang ghi nhận kết quả');
    const won = result({ kind: 'done', reward: 120, balance: 1360 });
    expect(won).toMatch(/\+120<\/span> xu/);
    expect(won).toContain('Thắng mức Khó · trận có thưởng 4/15 · ví: 1.360 xu');
    expect(result({ kind: 'done', reward: 0, balance: 50 })).toContain('Trận luyện tập');
    const offline = result({ kind: 'error', message: 'Mất mạng', retryable: true });
    expect(offline).toContain('Mất mạng');
    expect(offline).toContain('Gửi lại kết quả');
    expect(result({ kind: 'error', message: 'Quá sớm', retryable: false })).not.toContain(
      'Gửi lại kết quả',
    );
  });

  it('chưa nộp xong thì khoá "Đá tiếp" (trận mới huỷ trận cũ → mất thưởng)', () => {
    const rematchDisabled = (r: RewardStatus) =>
      /<button[^>]*disabled=""[^>]*>Đá tiếp/.test(result(r));
    expect(rematchDisabled({ kind: 'pending' })).toBe(true);
    expect(rematchDisabled({ kind: 'error', message: 'x', retryable: true })).toBe(true);
    expect(rematchDisabled({ kind: 'error', message: 'x', retryable: false })).toBe(false);
    expect(rematchDisabled({ kind: 'done', reward: 0, balance: 0 })).toBe(false);
  });

  it('hoà có luân lưu: hiện Hoà kèm Thắng luân lưu', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ResultScreen
          hud={hud({
            score: { home: 1, away: 1 },
            phase: 'full_time',
            shootout: { home: [true, true, true], away: [false, false, false], turn: null },
          })}
          difficulty="easy"
          matches={null}
          reward={{ kind: 'pending' }}
          onRetryReward={() => {}}
          onRematch={() => {}}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Thắng luân lưu</h1>');
    expect(html).toMatch(/Luân lưu <b class="num">3 – 0<\/b>/);
  });

  it('hiện sút trúng đích, kiểm soát bóng, người ghi bàn + kiến tạo', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ResultScreen
          hud={hud({
            score: { home: 1, away: 0 },
            phase: 'full_time',
            goals: [
              {
                team: 'home',
                clock: "12'",
                minute: 12,
                scorerId: 'home-P5',
                assistId: 'home-P2',
                ownGoal: false,
              },
            ],
          })}
          playerNames={{ 'home-P5': 'Vuketic' }}
          difficulty="easy"
          matches={null}
          reward={{ kind: 'pending' }}
          onRetryReward={() => {}}
          onRematch={() => {}}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Sút trúng đích');
    expect(html).toContain('58%');
    expect(html).toContain('Vuketic 12&#x27; (kiến tạo #3)');
  });

  it('menu đồ hoạ: preset Cao chọn sẵn; tắt hậu kỳ thì SSAO bị khoá', () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <GraphicsPanel graphics={DEFAULT_GRAPHICS} onChange={noop} />,
    );
    expect(html).toContain('Khán giả');
    expect(html).toContain('Hoàng hôn');
    const off = renderToStaticMarkup(
      <GraphicsPanel
        graphics={{ ...DEFAULT_GRAPHICS, overrides: { postFx: false } }}
        onChange={noop}
      />,
    );
    expect(html).toMatch(/aria-pressed="true">Cao</);
    expect(off).toMatch(/Che bóng môi trường[^]*?Cần bật hậu kỳ[^]*?disabled=""/);
    expect(off).toContain('Tuỳ chỉnh');
  });
});

describe('HalfTimeScreen', () => {
  const goal = (team: 'home' | 'away', minute: number, over = {}) => ({
    team,
    clock: `${minute}'`,
    minute,
    scorerId: `${team}-P5`,
    assistId: null,
    ownGoal: false,
    ...over,
  });

  it('F2: hết hiệp 1 chỉ có HalfTimeScreen — không còn banner "HẾT HIỆP 1" (key i18n đã bỏ)', () => {
    expect(Object.keys(viDict)).not.toContain('hud.halfBanner');
  });

  it('tỉ số, bàn nhà trên trục / khách dưới trục theo phút, 3 hàng chỉ số, nhắc bấm S', () => {
    const html = renderToStaticMarkup(
      <HalfTimeScreen
        hud={hud({
          half: 1,
          phase: 'half_time',
          goals: [goal('home', 9, { assistId: 'home-P2' }), goal('away', 45, { ownGoal: true })],
        })}
        playerNames={{ 'home-P5': 'Vuketic' }}
      />,
    );
    expect(html).toContain('HẾT HIỆP 1');
    expect(html).toContain('Nhà 2, Khách 1');
    expect(html).toMatch(/halftime__goal--home" style="left:20%"/);
    expect(html).toMatch(/halftime__goal--away" style="left:100%"/);
    expect(html).toContain('9&#x27; Vuketic · KT #3');
    expect(html).toContain('(phản lưới)');
    expect(html).toContain('Kiểm soát bóng');
    expect(html).toContain('Sút trúng đích');
    expect(html).toContain('<kbd class="kbd">S</kbd>');
  });

  it('PvP: tên hai người chơi và dòng nhắc riêng', () => {
    const html = renderToStaticMarkup(
      <HalfTimeScreen
        hud={hud({ phase: 'half_time' })}
        names={{ home: 'an', away: 'binh' }}
        prompt="chờ đối thủ"
      />,
    );
    expect(html).toContain('an');
    expect(html).toContain('binh');
    expect(html).toContain('chờ đối thủ');
    expect(html).not.toContain('<kbd');
  });
});

describe('SubBoard', () => {
  it('hiện tên đội, số người vào (▲) và người ra (▼)', () => {
    const html = renderToStaticMarkup(
      <SubBoard info={{ id: 1, team: 'home', inNumber: 12, outNumber: 7 }} />,
    );
    expect(html).toContain(viDict['hud.subBoardTitle']);
    expect(html).toContain(viDict['hud.home']);
    expect(html).toMatch(/sub-board__in[^>]*>▲12</);
    expect(html).toMatch(/sub-board__out[^>]*>▼7</);
    expect(html).toContain('aria-hidden="true"');
  });

  it('đội khách ghi tên đội khách; hết giờ (info null) thì không vẽ gì', () => {
    const away = renderToStaticMarkup(
      <SubBoard info={{ id: 2, team: 'away', inNumber: 3, outNumber: 9 }} />,
    );
    expect(away).toContain(viDict['hud.away']);
    expect(renderToStaticMarkup(<SubBoard info={null} />)).toBe('');
  });
});
