-- 정보 수정 제안 항목 개편 (2026-10-20, app/info-correction.tsx)
--
-- 견주가 실제로 "다르다"고 느끼는 건 주소가 아니라 소개글·편의시설·반려견 규칙이다.
-- 앱 항목을 소개글 / 편의시설 / 반려견 규칙 / 이용 불가(closed) / 이름·분류·전화 / 기타로 바꾼다.
--
-- 새 값: description · facilities · pet_rules · basic_info
--   admin_apply_edit_suggestion의 else 갈래로 간다 = 자동 반영 없이 기록만(other와 같다).
--   운영자가 장소를 직접 고친 뒤 제안을 닫는다. 사용자 글을 장소 소개에 그대로 써넣지 않기 위해서다.
-- 옛 값: name · category · address 는 남긴다 — 이미 쌓인 제안과 구버전 앱(1.0.2 이하)이 계속 보낸다.
alter table public.edit_suggestions drop constraint if exists edit_suggestions_field_check;
alter table public.edit_suggestions add constraint edit_suggestions_field_check
  check (field in ('name','category','address','closed','other','photo',
                   'description','facilities','pet_rules','basic_info'));
