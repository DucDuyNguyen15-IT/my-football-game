import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as en from '@zxcvbn-ts/language-en';
import { setPasswordChecker } from './passwordStrength';

// Từ khoá riêng của game / tiếng Việt hay gặp mà từ điển chung không có.
const GAME_WORDS = ['matkhau', 'bongda', 'fconline', 'vietnam', 'saigon', 'hanoi', 'pitch'];

/**
 * Nạp từ điển zxcvbn-ts (nặng ~1 MB) cho `evaluatePasswordStrength`. Tách file riêng để web chỉ tải
 * khi cần (dynamic import); server import tĩnh một lần. Gọi nhiều lần vô hại.
 */
export function installPasswordDictionary(): void {
  setPasswordChecker(
    new ZxcvbnFactory({
      dictionary: { ...common.dictionary, ...en.dictionary, game: GAME_WORDS },
      graphs: common.adjacencyGraphs,
    }),
  );
}

installPasswordDictionary();
