/**
 * 소셜 로그인 제공자 세션 정리
 *
 * 왜 필요한가:
 *   Supabase 세션(`supabase.auth.signOut()`)만 끊으면 카카오/구글 **네이티브 SDK 세션은 그대로 남는다.**
 *   그 상태에서 로그인 버튼을 다시 누르면 SDK가 남은 세션으로 즉시 토큰을 발급해
 *   **계정 선택 화면 없이 직전 계정으로 재로그인**된다. 그 결과
 *     - 기기를 물려받은 사람이 이전 소유자 계정으로 들어갈 수 있고
 *     - 사용자가 다른 카카오/구글 계정으로 바꿀 방법이 앱 안에 없다.
 *
 *   그래서 로그아웃·탈퇴 시 제공자 세션까지 함께 끊는다.
 *
 * 주의:
 *   - 실패해도 로그아웃 흐름 자체를 막지 않는다(이미 만료된 세션 등 정상 상황이 있음).
 *   - `unlink`는 **연결 해제**(탈퇴 전용). 다시 쓰려면 동의 절차를 새로 거쳐야 한다.
 */

type SeverOptions = {
  /** true면 연결 자체를 해제한다(탈퇴 시). 기본은 세션만 종료. */
  unlink?: boolean;
};

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ensureSocialSdks } from './socialInit';
import { reportError } from '../utils/errorReporter';

/**
 * 로그아웃 직후 첫 카카오 로그인은 계정 선택 화면을 띄운다 (2026-10-25 승일님, B안).
 *
 * SDK logout은 **우리 앱 토큰만** 지운다. 휴대폰의 카카오톡은 그대로 로그인돼 있어서,
 * 다음 로그인 때 카카오톡이 확인 화면 없이 바로 돌아온다 — 어느 계정인지 볼 틈도,
 * 다른 계정으로 바꿀 방법도 없다. 그래서 직접 로그아웃(·탈퇴·이용 제한)한 다음 한 번만
 * 카카오 계정 로그인의 '계정 선택'으로 보낸다. 평소 로그인은 카카오톡 간편 로그인 그대로.
 *
 * ⚠️ 계정 선택(SelectAccount)은 카카오 **계정** 로그인에서만 동작한다. 카카오톡 로그인에서는
 *    라이브러리가 prompts를 무시한다(@react-native-kakao/user 2.4.6 Android 코드 확인).
 */
const KAKAO_SELECT_NEXT_KEY = 'dogear:kakao-select-account-next:v1';

export async function shouldSelectKakaoAccount(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(KAKAO_SELECT_NEXT_KEY)) === '1'; } catch { return false; }
}

export async function clearKakaoSelectAccount(): Promise<void> {
  try { await AsyncStorage.removeItem(KAKAO_SELECT_NEXT_KEY); } catch { /* 다음에 한 번 더 고르게 될 뿐 */ }
}

export async function severSocialSessions(options: SeverOptions = {}): Promise<void> {
  // 로그인 화면을 거치지 않고(세션 복원) 들어온 경우에도 SDK가 초기화돼 있어야 logout/unlink가 동작한다
  ensureSocialSdks();
  await Promise.allSettled([
    severKakao(options),
    severGoogle(options),
    AsyncStorage.setItem(KAKAO_SELECT_NEXT_KEY, '1'),
  ]);
}

async function severKakao({ unlink }: SeverOptions): Promise<void> {
  try {
    const kakao: any = await import('@react-native-kakao/user').catch(() => null);
    if (!kakao) return;
    if (unlink && typeof kakao.unlink === 'function') {
      await kakao.unlink();
      return;
    }
    if (typeof kakao.logout === 'function') await kakao.logout();
  } catch (e: any) {
    // 세션이 이미 없으면 SDK가 에러를 던진다 — 로그아웃은 무시하되, 탈퇴(unlink) 실패는 남긴다(카카오 정책 의무)
    if (unlink) reportError(new Error(`kakao unlink failed: ${e?.message ?? e}`), 'handled');
  }
}

async function severGoogle({ unlink }: SeverOptions): Promise<void> {
  try {
    const mod: any = await import('@react-native-google-signin/google-signin').catch(() => null);
    const GoogleSignin = mod?.GoogleSignin;
    if (!GoogleSignin) return;
    if (unlink && typeof GoogleSignin.revokeAccess === 'function') {
      await GoogleSignin.revokeAccess();
    }
    if (typeof GoogleSignin.signOut === 'function') await GoogleSignin.signOut();
  } catch {
    // 미로그인 상태 등은 무시
  }
}
