import type { Rarity } from './domain';

export type PasswordHintKey =
  | 'empty'
  | 'tooShort'
  | 'common'
  | 'matchesUsername'
  | 'repeatOrSeq'
  | 'addVariety'
  | 'makeLonger'
  | 'strong';

export interface PasswordChecks {
  minLength: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  noRepeatOrSeq: boolean;
  notCommon: boolean;
  notUsername: boolean;
}

export interface PasswordStrength {
  /** Bậc độ hiếm tương ứng 4 màu thẻ: Đồng / Bạc / Vàng / Huyền thoại. */
  tier: Rarity;
  /** 0 khi rỗng, 1..4 ứng với Đồng..Huyền thoại. */
  level: 0 | 1 | 2 | 3 | 4;
  /** Mã gợi ý ngắn ưu tiên cao nhất để tăng sức mạnh mật khẩu. */
  hint: PasswordHintKey;
  checks: PasswordChecks;
}

type Checker = {
  check(
    pw: string,
    userInputs?: string[],
  ): { score: 0 | 1 | 2 | 3 | 4; sequence: { pattern: string }[] };
};
let checker: Checker | null = null;
/** Do `passwordDictionary.ts` gọi sau khi nạp từ điển; chưa nạp thì `evaluatePasswordStrength` chỉ dùng luật cơ bản. */
export const setPasswordChecker = (c: Checker): void => {
  checker = c;
};
/** Đã nạp từ điển zxcvbn-ts chưa (web dùng để chưa hiện nhãn khi đang tải). */
export const isPasswordDictionaryReady = (): boolean => checker !== null;

function overlapsUsername(lowerPw: string, username?: string): boolean {
  const user = username?.trim().toLowerCase() ?? '';
  if (user.length < 3 || lowerPw.length === 0) return false;
  if (lowerPw === user || lowerPw.includes(user)) return true;
  if (lowerPw.length >= 4 && user.includes(lowerPw)) return true;
  const stripped = lowerPw.replace(/[^a-z0-9_]/g, '');
  if (stripped.length >= 3 && (stripped === user || stripped.includes(user))) return true;
  return false;
}

/**
 * Ước lượng độ mạnh mật khẩu thuần phía client, trả về 4 bậc theo độ hiếm thẻ:
 * Đồng (rất yếu, khoá đăng ký) → Bạc → Vàng → Huyền thoại.
 */
export function evaluatePasswordStrength(
  password: string,
  username?: string,
  email?: string,
): PasswordStrength {
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  const minLength = password.length >= 8;
  const lower = password.toLowerCase();
  const emailName = email?.split('@')[0];
  const userInputs = [username, emailName].filter((x): x is string => !!x && x.length >= 3);
  const notUsername = !overlapsUsername(lower, username) && !overlapsUsername(lower, emailName);
  const result = password.length > 0 && checker ? checker.check(password, userInputs) : null;
  const patterns = result?.sequence.map((m) => m.pattern) ?? [];
  const noRepeatOrSeq = !patterns.some(
    (p) => p === 'repeat' || p === 'sequence' || p === 'spatial',
  );
  // zxcvbn chấm 0–2 = Yếu (Password1!, Admin@123, P@ssw0rd! đều ≤ 2); chưa nạp từ điển thì không chặn thêm.
  const notCommon = !result || result.score >= 3;

  const checks: PasswordChecks = {
    minLength,
    hasLower,
    hasUpper,
    hasDigit,
    hasSymbol,
    noRepeatOrSeq,
    notCommon,
    notUsername,
  };

  if (password.length === 0) {
    return { tier: 'bronze', level: 0, hint: 'empty', checks };
  }

  const classes = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

  // Lỗi cứng (khoá nút Đăng ký). zxcvbn 0–1 = Yếu; ưu tiên gợi ý cụ thể nhất.
  const weakHint: PasswordHintKey | null = !minLength
    ? 'tooShort'
    : !notUsername
      ? 'matchesUsername'
      : !notCommon
        ? patterns.includes('dictionary')
          ? 'common'
          : !noRepeatOrSeq
            ? 'repeatOrSeq'
            : 'addVariety'
        : null;
  if (weakHint) return { tier: 'bronze', level: 1, hint: weakHint, checks };

  // Chưa nạp từ điển: chỉ có luật cứng ở trên, coi như Bạc (server vẫn quyết định cuối).
  // Điểm 3 = Bạc; điểm 4 = Vàng, từ 12 ký tự trở lên = Huyền thoại.
  const level: 2 | 3 | 4 = result?.score === 4 ? (password.length >= 12 ? 4 : 3) : 2;
  const tier = (['silver', 'gold', 'legend'] as const)[level - 2]!;
  const hint: PasswordHintKey = !noRepeatOrSeq
    ? 'repeatOrSeq'
    : level === 4
      ? 'strong'
      : classes < 3
        ? 'addVariety'
        : 'makeLonger';
  return { tier, level, hint, checks };
}

/** Chỉ cho phép đăng ký từ bậc Bạc (level >= 2) trở lên. */
export const isPasswordAcceptable = (strength: PasswordStrength): boolean => strength.level >= 2;
