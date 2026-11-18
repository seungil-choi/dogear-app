/**
 * 발도장 정책 — 위치 근접성 검증
 *
 * 정책:
 *   1. 사용자는 spot 좌표로부터 반경 N m 안에 있어야 발도장 가능
 *   2. 카테고리별 면적이 다르므로 override 허용
 *      - 공원/산책로/강변/해변: 면적 크므로 60~150m 허용
 *      - 쉼터/시설: 점포 단위이므로 20m
 *   3. GPS 정확도가 너무 낮으면(>100m) 차단 (위치 신뢰 불가)
 *   4. 정확도 마진: 거리 + (accuracy * 0.5) 까지 허용
 *
 * 변경 시: 이 파일 한 곳만 수정. paw-checkin.tsx에서 import해서 사용.
 * 서버 측 검증(Edge Function `paw-checkin`)에도 같은 정책을 미러링해야 함.
 */
import type { SpotCategory } from '@/types';

/**
 * 카테고리별 허용 반경 (m). 미지정 카테고리는 DEFAULT_RADIUS_M 사용.
 *
 * 2026-11-18 상향(승일님 결정): 실기기 테스트에서 너무 빡빡했다.
 *   - 아이폰은 실내에서 와이파이 측위라 정확도가 ~65m로 나와, 예전 '50m 넘으면 차단'에 전부 걸렸다.
 *   - 장소 핀 자체가 건물 중심·입구와 10~30m 어긋나는 일이 흔하다.
 *   - 회사 건물 안 '테스트 장소'(기타)에서 아이폰 위치가 핀과 93m 떨어져 찍혀 막혔다.
 *   이전 값: 공원 60 · 산책로/해변 100 · 강변 150 · 시설/쉼터/기타 20, 차단 50, 마진 정확도×0.5(최대 20).
 */
const CATEGORY_RADIUS_M: Partial<Record<SpotCategory, number>> = {
  park:      100,  // 공원: 핀이 공원 한가운데라 입구·가장자리까지
  trail:     150,  // 산책로: 선형이라 여유가 필요
  riverside: 200,  // 강변/하천: 한강공원 등 매우 김
  beach:     150,  // 해변
  rest_spot:  50,  // 쉼터
  // 시설(동반 음식점 포함)은 '그 건물에 있었다'를 확인하는 것이지 문 앞을 증명하는 게 아니다
  pet_cafe:     50,
  vet:          50,
  pet_grooming: 50,
  pet_boarding: 50,
  other:        50,
};

export const PAWMARK_PROXIMITY = {
  /** 카테고리 미지정 시 기본 반경 */
  DEFAULT_RADIUS_M: 50,
  /** GPS accuracy가 이보다 크면 신뢰 불가로 보고 차단 (아이폰 실내 ~65m는 통과) */
  MIN_ACCURACY_M: 100,
  /** 거리 허용 = 반경 + min(accuracy * RATIO, MAX_MARGIN) */
  ACCURACY_MARGIN_RATIO: 1,
  /** 마진 상한 — 정확도가 나빠도 이 이상은 봐주지 않는다 */
  MAX_ACCURACY_MARGIN_M: 50,
} as const;

/**
 * 발도장 1회에 붙일 수 있는 사진 수 (0장도 허용 — 사진은 선택 입력).
 *
 * 이 값은 세 곳이 같이 알아야 한다: 고르는 화면, 스토어(방어적 절단),
 * 그리고 서버(Edge Function `paw-checkin`의 검증).
 * 앞의 둘은 여기서 import하고, 서버는 Deno라 import가 안 되므로 값을 복제하되
 * 미러임을 주석으로 못박아 뒀다. **바꿀 때 서버도 함께 바꿀 것.**
 */
export const MAX_CHECKIN_PHOTOS = 3;

/** 동일 강아지 × 동일 spot에서 연속 발도장 최소 간격 (ms). 서버 검증과 미러. */
const PAWMARK_COOLDOWN_MS = 60 * 60 * 1000; // 1시간

/** last_visit_at으로부터 쿨다운까지 남은 시간 (ms). 0 이하면 가능. */
export function pawmarkCooldownRemainingMs(lastVisitAtIso?: string | null): number {
  if (!lastVisitAtIso) return 0;
  const last = new Date(lastVisitAtIso).getTime();
  if (Number.isNaN(last)) return 0;
  const elapsed = Date.now() - last;
  return Math.max(0, PAWMARK_COOLDOWN_MS - elapsed);
}

export function getPawmarkRadius(category?: SpotCategory): number {
  if (category && CATEGORY_RADIUS_M[category] != null) {
    return CATEGORY_RADIUS_M[category]!;
  }
  return PAWMARK_PROXIMITY.DEFAULT_RADIUS_M;
}
