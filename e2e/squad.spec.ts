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
