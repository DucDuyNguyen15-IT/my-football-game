import { describe, expect, it } from 'vitest';
import './passwordDictionary';
import { evaluatePasswordStrength, isPasswordAcceptable } from './passwordStrength';

describe('evaluatePasswordStrength', () => {
  it('mật khẩu rỗng → level 0, hint empty, chưa đạt', () => {
    const res = evaluatePasswordStrength('');
    expect(res.level).toBe(0);
    expect(res.tier).toBe('bronze');
    expect(res.hint).toBe('empty');
    expect(isPasswordAcceptable(res)).toBe(false);
  });

  it('ngắn hơn 8 ký tự → bậc Đồng (khoá đăng ký)', () => {
    const res = evaluatePasswordStrength('Ab1!xyz');
    expect(res.tier).toBe('bronze');
    expect(res.level).toBe(1);
    expect(res.hint).toBe('tooShort');
    expect(isPasswordAcceptable(res)).toBe(false);
  });

  it('mật khẩu phổ biến (kể cả biến thể hoa/ký tự đặc biệt) bị hạ xuống Đồng', () => {
    for (const pw of [
      '12345678',
      'Password123',
      'Password1!',
      'Admin@123',
      'P@ssw0rd!',
      'QWERTYUIOP',
      'bongda123',
      'matkhau123',
    ]) {
      const res = evaluatePasswordStrength(pw);
      expect(res.tier, pw).toBe('bronze');
      expect(isPasswordAcceptable(res), pw).toBe(false);
    }
    expect(evaluatePasswordStrength('Password1!').hint).toBe('common');
  });

  it('email được đưa vào userInputs: phần trước @ bị coi là dễ đoán', () => {
    const res = evaluatePasswordStrength('quangvinh2026', undefined, 'quangvinh@example.com');
    expect(res.tier).toBe('bronze');
    expect(res.hint).toBe('matchesUsername');
  });

  it('trùng hoặc chứa tên đăng nhập → bậc Đồng', () => {
    const same = evaluatePasswordStrength('minh_nguyen99', 'minh_nguyen');
    expect(same.tier).toBe('bronze');
    expect(same.hint).toBe('matchesUsername');
    expect(isPasswordAcceptable(same)).toBe(false);

    const exact = evaluatePasswordStrength('MinhTran1!', 'minhtran');
    expect(exact.tier).toBe('bronze');
    expect(exact.hint).toBe('matchesUsername');
  });

  it('chuỗi lặp hoặc tuần tự đơn giản → bậc Đồng', () => {
    for (const pw of ['aaaaaaaa', 'abababab', 'abcd9999', '12349999', 'qwer5678']) {
      const res = evaluatePasswordStrength(pw);
      expect(res.tier, pw).toBe('bronze');
      expect(isPasswordAcceptable(res), pw).toBe(false);
    }
  });

  it('mật khẩu 3 từ ngẫu nhiên nối gạch → Huyền thoại', () => {
    for (const pw of ['mat-khau-dai', 'e2e-mat-khau-123', 'dung-mat-khau']) {
      const res = evaluatePasswordStrength(pw, 'thanh');
      expect(res.tier, pw).toBe('legend');
      expect(res.hint === 'strong' || res.hint === 'repeatOrSeq', pw).toBe(true);
      expect(isPasswordAcceptable(res), pw).toBe(true);
    }
  });
});

describe('RegisterRequest dùng chung luật độ mạnh (server chặn mật khẩu Yếu)', () => {
  const base = { username: 'user_a', acceptTerms: true as const };
  it('từ chối mật khẩu Yếu dù đủ 8 ký tự', async () => {
    const { RegisterRequest } = await import('./api/auth');
    for (const password of [
      '12345678',
      'abcdefgh',
      'user_a12',
      'Password1!',
      'Admin@123',
      'P@ssw0rd!',
    ])
      expect(RegisterRequest.safeParse({ ...base, password }).success).toBe(false);
  });
  it('nhận mật khẩu từ Bạc trở lên', async () => {
    const { RegisterRequest } = await import('./api/auth');
    expect(RegisterRequest.safeParse({ ...base, password: 'mat-khau-dai' }).success).toBe(true);
  });
});
