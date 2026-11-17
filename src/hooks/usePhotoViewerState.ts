/**
 * 사진 전체화면 뷰어의 열림 상태 — 세 화면(장소 상세·장소 사진·내 갤러리) 공용.
 *
 * 왜 따로 뺐나 (2026-11-17 iOS 실기기 QA):
 *   아이폰에서 사진을 열고 닫으면 곧바로 다시 열려 "닫기가 안 되고 루프를 돈다".
 *   iOS는 Modal이 사라지는 순간 그 탭의 손뗌이 **뒤에 있던 썸네일**로 전달되는 일이 있고,
 *   그 썸네일의 onPress가 뷰어를 다시 연다. 또 닫히는 중인 목록이 스크롤 종료 이벤트를 내면
 *   onIndexChange가 숫자를 넣어 다시 연다. 두 경로 모두 여기서 막는다.
 *
 *   - 닫은 직후 REOPEN_GUARD_MS 동안 들어오는 '열기'는 무시한다.
 *   - 닫힌 상태에서 들어오는 '페이지 바뀜'은 무시한다(다시 열지 않는다).
 *   - 범위를 벗어난 번호(-1 등)로는 열지 않는다.
 */
import { useCallback, useRef, useState } from 'react';

const REOPEN_GUARD_MS = 450;

export function usePhotoViewerState(count: number) {
  const [index, setIndex] = useState<number | null>(null);
  const closedAt = useRef(0);
  const openRef = useRef(false);

  const open = useCallback((i: number) => {
    if (Date.now() - closedAt.current < REOPEN_GUARD_MS) return;
    if (!Number.isInteger(i) || i < 0 || i >= count) return;
    openRef.current = true;
    setIndex(i);
  }, [count]);

  const close = useCallback(() => {
    openRef.current = false;
    closedAt.current = Date.now();
    setIndex(null);
  }, []);

  const changeIndex = useCallback((i: number) => {
    if (!openRef.current) return;
    if (!Number.isInteger(i) || i < 0 || i >= count) return;
    setIndex(i);
  }, [count]);

  return { index, open, close, changeIndex };
}
