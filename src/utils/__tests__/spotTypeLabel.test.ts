/**
 * 반려견 동반 음식점 라벨 회귀 테스트.
 * 식품안전나라 업소는 category='pet_cafe'로 들어가지만, '애견 카페'로 보이면
 * 일반 식당·카페가 강아지 전용 공간처럼 오해된다. 세부 유형 이름이 반드시 나와야 한다.
 */
import { spotTypeLabel, categoryLabel } from '../labels';
import { parkIllustration } from '../../constants/parkIllustrations';

describe('spotTypeLabel', () => {
  it.each([
    ['restaurant', '반려견 동반 식당'],
    ['cafe', '반려견 동반 카페'],
    ['bakery', '반려견 동반 베이커리'],
  ])('pet_cafe + %s → %s', (sub, label) => {
    expect(spotTypeLabel('pet_cafe', sub)).toBe(label);
  });

  it('세부 유형이 없거나 모르는 값이면 기존 애견 카페 그대로', () => {
    expect(spotTypeLabel('pet_cafe', null)).toBe('애견 카페');
    expect(spotTypeLabel('pet_cafe', undefined)).toBe('애견 카페');
    expect(spotTypeLabel('pet_cafe', 'unknown')).toBe('애견 카페');
  });

  it('다른 카테고리는 subcategory와 상관없이 기존 라벨', () => {
    expect(spotTypeLabel('park', '어린이공원')).toBe(categoryLabel.park);
    // 공원 subcategory에 우연히 같은 영문 키가 와도 음식점으로 바뀌지 않는다
    expect(spotTypeLabel('park', 'cafe')).toBe('공원');
  });
});

describe('동반 음식점 일러스트', () => {
  const PET_CAFE = parkIllustration(null, 'pet_cafe');
  const PARK = parkIllustration(null, 'park');

  it.each(['restaurant', 'cafe', 'bakery'])('subcategory=%s 는 애견 카페 일러스트(공원 아님)', sub => {
    expect(parkIllustration(sub, 'pet_cafe')).toBe(PET_CAFE);
    expect(parkIllustration(sub, 'pet_cafe')).not.toBe(PARK);
  });

  it.each(['반려견 동반 식당', '반려견 동반 카페', '반려견 동반 베이커리'])(
    'SpotCard처럼 라벨만 넘겨도 %s 는 애견 카페 일러스트', label => {
      expect(parkIllustration(null, label)).toBe(PET_CAFE);
    });
});
