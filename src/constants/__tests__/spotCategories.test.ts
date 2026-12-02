/**
 * 홈 '오늘의 추천' 대상 판정 회귀 테스트.
 * 반려견 동반 음식점(식품안전나라 2,890곳)이 추천 3칸을 차지하면 산책지 추천이 사라진다.
 */
import { isRecommendableCategory } from '../spotCategories';

describe('isRecommendableCategory', () => {
  it.each(['park', 'trail', 'riverside', 'rest_spot', 'beach', 'other'] as const)(
    '산책지 %s는 추천한다', (cat) => {
      expect(isRecommendableCategory(cat)).toBe(true);
    },
  );

  it.each(['vet', 'pet_grooming', 'pet_boarding'] as const)('볼일 시설 %s는 뺀다', (cat) => {
    expect(isRecommendableCategory(cat)).toBe(false);
  });

  it.each(['restaurant', 'cafe', 'bakery'])('반려견 동반 음식점(pet_cafe + %s)은 뺀다', (sub) => {
    expect(isRecommendableCategory('pet_cafe', sub)).toBe(false);
  });

  it('세부 유형 없는 애견 카페는 목적지라 추천한다', () => {
    expect(isRecommendableCategory('pet_cafe')).toBe(true);
    expect(isRecommendableCategory('pet_cafe', null)).toBe(true);
    expect(isRecommendableCategory('pet_cafe', 'unknown')).toBe(true);
  });

  it('산책지는 subcategory 값과 상관없이 추천한다', () => {
    expect(isRecommendableCategory('park', 'cafe')).toBe(true);
  });
});
