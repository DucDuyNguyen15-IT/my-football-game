/**
 * E2E tương tác màn Đội hình (spec F9) và thay người trong trận (F12): test vitest chạy môi trường
 * node nên bấm / kéo / Esc kiểm ở đây.
 */
import { expect, test, type Page } from '@playwright/test';

async function register(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.sessionStorage.setItem('mfg.introSeen', '1');
    window.localStorage.setItem('pitch.gfx', JSON.stringify({ preset: 'low' }));
  });
  await page.goto('/login?mode=register');
  await page.getByLabel('Tên đăng nhập').fill(`sq_${Date.now().toString(36)}`);
  await page.getByLabel('Mật khẩu', { exact: true }).fill('e2e-mat-khau-123');
  await page.getByLabel('Nhập lại mật khẩu', { exact: true }).fill('e2e-mat-khau-123');
  await page.getByRole('checkbox', { name: /Tôi đồng ý/ }).check();
  await page.getByRole('button', { name: 'Tạo tài khoản & nhận quà' }).click();
  await expect(page).toHaveURL(/\/shop/);
}

test('kính lúp: hiện khi bấm cầu thủ, mở chi tiết bằng bàn phím, Esc đóng và trả focus', async ({
  page,
}) => {
  await register(page);
  await page.goto('/squad');
  const zoom = page.getByRole('button', { name: /^Xem chi tiết thẻ / });
  const starter = page.getByRole('region', { name: 'Sân' }).getByRole('button').first();
  const bench = page
    .getByRole('region', { name: /^Dự bị/ })
    .getByRole('button')
    .first();

  await expect(zoom).toHaveCount(0);
  await bench.click();
  await expect(zoom).toHaveCount(1);
  await bench.click();
  await expect(zoom).toHaveCount(0);

  await starter.press('Enter');
  await page.keyboard.press('Tab');
  await expect(zoom).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Chi tiết thẻ' });
  await expect(dialog.getByText('Chân thuận')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(zoom).toBeFocused();

  await page.getByRole('heading', { level: 1 }).click();
  await expect(zoom).toHaveCount(0);
  // Ô vẫn đang chọn → đổi chỗ như cũ.
  await expect(starter).toHaveAttribute('aria-pressed', 'true');
});

test('thay người trên sơ đồ: chọn dự bị → bấm người trên sân, hủy, rồi kéo thả', async ({
  page,
}) => {
  await register(page);
  await page.evaluate(() => window.localStorage.setItem('pitch.tutorialSeen', '1'));
  await page.goto('/play?difficulty=easy&half=600');
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await page.getByRole('button', { name: 'Vào trận' }).click();
  const pause = page.getByRole('button', { name: 'Esc · Tạm dừng' });
  await expect(pause).toBeVisible({ timeout: 60_000 });
  // Phát bóng cho bóng sống rồi mới tạm dừng → lệnh nằm chờ.
  await page.keyboard.press('s', { delay: 80 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Thay người/ }).click();
  const pitch = page.getByRole('region', { name: 'Sơ đồ đội hình trên sân' });
  const bench = page.getByRole('button', { name: /^Dự bị: .*, (DF|Hậu vệ)/ }).first();
  const target = pitch.getByRole('button', { name: /^Trên sân ô P/ }).first();
  const badge = pitch.getByText('Sẽ thay khi bóng chết');

  await bench.press('Enter');
  await target.press('Enter');
  await expect(badge).toBeVisible();
  await pitch.getByRole('button', { name: /^Hủy lệnh/ }).click();
  await expect(badge).toHaveCount(0);

  const from = (await bench.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(badge).toBeVisible();
});
