import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_MATCH_SPEED,
  MatchHistoryPage,
  MatchResult,
  StartedMatch,
  type Difficulty,
  type MatchSpeed,
  type Me,
  type SubmitMatchResultRequest,
} from '@pitch/shared';
import { meKey } from './auth';
import { apiFetch, ApiClientError } from './client';
import { missionsKey } from './missions';

export interface StartMatchVars {
  difficulty: Difficulty;
  speed?: MatchSpeed;
}

/**
 * Bắt đầu trận vs máy (POST /matches): server dựng đội nhà từ đội hình đã lưu, sinh đội máy + seed
 * + match token + chốt tốc độ trận. Token giữ lại để nộp kết quả.
 */
export function useStartMatch() {
  return useMutation({
    mutationFn: ({ difficulty, speed = DEFAULT_MATCH_SPEED }: StartMatchVars) =>
      apiFetch('/matches', StartedMatch, { method: 'POST', body: { difficulty, speed } }),
  });
}

/**
 * Lỗi đáng thử lại: mạng, 5xx, 408, 429 (server chưa ghi gì, token vẫn dùng được). Lỗi nghiệp vụ
 * 4xx khác (token sai, quá sớm…) gửi lại cũng vậy.
 */
export function isTransientError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return true;
  if (err.status === 408 || err.status === 429) return true;
  return !(err.status >= 400 && err.status < 500);
}

export interface SubmitResultVars {
  matchId: string;
  body: SubmitMatchResultRequest;
}

/**
 * Nộp kết quả cuối trận (POST /matches/:id/result). Thử lại tự động khi lỗi mạng/5xx với **cùng
 * token** — server trả lại kết quả cũ nếu lần trước đã ghi nhận, xu không bị cộng hai lần.
 */
export function useSubmitMatchResult() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, body }: SubmitResultVars) =>
      apiFetch(`/matches/${matchId}/result`, MatchResult, { method: 'POST', body }),
    retry: (count, err) => count < 3 && isTransientError(err),
    onSuccess: (result) => {
      qc.setQueryData<Me | null>(meKey, (me) => me && { ...me, coins: result.balance });
      qc.setQueryData(missionsKey, result.missions);
      void qc.invalidateQueries({ queryKey: meKey });
    },
  });
}

export const matchHistoryKey = ['matches', 'history'] as const;

/** Lịch sử trận của mình (GET /matches), tải thêm bằng `nextCursor`. */
export function useMatchHistory() {
  return useInfiniteQuery({
    queryKey: matchHistoryKey,
    queryFn: ({ pageParam }) =>
      apiFetch(`/matches${pageParam ? `?cursor=${pageParam}` : ''}`, MatchHistoryPage),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
