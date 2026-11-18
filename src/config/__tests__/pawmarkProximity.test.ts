/**
 * 발도장 근접 정책을 잠근다.
 *
 * 왜 테스트가 필요한가:
 *   집에서 공원 발도장이 찍히는 사고가 있었다. 원인은 두 가지였고 둘 다 여기서 막는다.
 *     ① 허용 반경이 넓었다(공원 100m + 정확도 마진 최대 50m = 실질 150m)
 *        → 2026-08-23 1차 조정: 공원 30 / 산책로·해변 50 / 강변 100 / 나머지 10
 *        → 2026-09-02 재상향: 10m가 과했다. 도심 GPS 오차가 20~40m라
 *           "병원 앞에 서 있는데 안 찍힘"이 잦았다. 강변 150 / 나머지 2배.
 *           목적은 '그 건물에 있었다' 확인이지 '그 문 앞에 섰다' 증명이 아니다.
 *        → 2026-11-18 재상향(실기기 QA): 아이폰 실내 정확도 ~65m가 '50m 초과 차단'에 전부 걸렸고,
 *           건물 안에서 핀과 93m 차이로 막혔다. 공원 100 / 산책로·해변 150 / 강변 200 / 나머지 50,
 *           차단 100m, 마진 = min(정확도, 50).
 *     ② 마진에 상한이 없어 **정확도가 나쁠수록 더 관대해졌다** — 정반대여야 한다
 *
 *   같은 값이 서버(supabase/functions/paw-checkin)에도 복제돼 있다. Deno라 import가
 *   안 돼서 값을 옮겨 적는 구조라, 한쪽만 고치면 조용히 어긋난다.
 *   ⚠️ 이 파일을 고칠 일이 생기면 **서버도 같이 고쳤는지 확인할 것.**
 */
import { PAWMARK_PROXIMITY, getPawmarkRadius } from '../checkin';

describe('발도장 허용 반경', () => {
  it('공원 100 / 산책로·해변 150 / 강변 200', () => {
    expect(getPawmarkRadius('park')).toBe(100);
    expect(getPawmarkRadius('trail')).toBe(150);
    expect(getPawmarkRadius('beach')).toBe(150);
    expect(getPawmarkRadius('riverside')).toBe(200);
  });

  it('시설(카페·병원·미용·호텔·동반 음식점)과 쉼터·기타는 50m — 건물 안에서도 찍히게', () => {
    for (const c of ['pet_cafe', 'vet', 'pet_grooming', 'pet_boarding', 'rest_spot', 'other'] as const) {
      expect(getPawmarkRadius(c)).toBe(50);
    }
  });

  it('모르는 카테고리는 가장 좁은 기본값을 쓴다', () => {
    expect(getPawmarkRadius(undefined)).toBe(PAWMARK_PROXIMITY.DEFAULT_RADIUS_M);
    expect(PAWMARK_PROXIMITY.DEFAULT_RADIUS_M).toBe(50);
  });

  it('어떤 카테고리도 200m를 넘지 않는다 — 상한이 없으면 다시 집에서 찍힌다', () => {
    const all = ['park', 'trail', 'riverside', 'beach', 'rest_spot',
                 'pet_cafe', 'vet', 'pet_grooming', 'pet_boarding', 'other'] as const;
    for (const c of all) expect(getPawmarkRadius(c)).toBeLessThanOrEqual(200);
  });
});

describe('정확도 마진', () => {
  /** geo.ts·서버가 쓰는 것과 같은 식 */
  const margin = (accuracy: number) =>
    Math.min(accuracy * PAWMARK_PROXIMITY.ACCURACY_MARGIN_RATIO,
             PAWMARK_PROXIMITY.MAX_ACCURACY_MARGIN_M);

  it('상한이 있다 — 정확도가 나쁠수록 관대해지면 안 된다', () => {
    expect(margin(10)).toBe(10);
    expect(margin(40)).toBe(40);
    expect(margin(500)).toBe(PAWMARK_PROXIMITY.MAX_ACCURACY_MARGIN_M);
  });

  it('공원 실질 허용치는 최대 150m다 (100 + 마진 상한 50)', () => {
    expect(getPawmarkRadius('park') + margin(9999)).toBe(150);
  });

  it('시설 실질 허용치는 최대 100m다 (50 + 마진 상한 50)', () => {
    expect(getPawmarkRadius('vet') + margin(9999)).toBe(100);
  });

  it('정확도가 100m보다 나쁘면 아예 차단한다 (아이폰 실내 ~65m는 통과)', () => {
    expect(PAWMARK_PROXIMITY.MIN_ACCURACY_M).toBe(100);
  });
});

describe('2026-11-18 실기기 사례', () => {
  const margin = (accuracy: number) =>
    Math.min(accuracy * PAWMARK_PROXIMITY.ACCURACY_MARGIN_RATIO, PAWMARK_PROXIMITY.MAX_ACCURACY_MARGIN_M);
  it('회사 건물 안 테스트 장소(기타): 아이폰 실내 정확도 65m, 핀과 93m → 통과', () => {
    const accuracy = 65;
    expect(accuracy).toBeLessThanOrEqual(PAWMARK_PROXIMITY.MIN_ACCURACY_M);
    expect(93).toBeLessThanOrEqual(getPawmarkRadius('other') + margin(accuracy));
  });
});
