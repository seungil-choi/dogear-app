/**
 * 로그인 화면
 *
 * 가입/로그인 방식:
 *   - 이메일 + 비밀번호 (Supabase Auth)
 *   - SNS: 카카오 / 네이버 / 애플 / 구글 (각 SDK)
 *
 * 구조:
 *   - 상단 뒤로가기 + 브랜드
 *   - 이메일/비번 입력 + 로그인 버튼
 *   - 회원가입 / 비번 찾기 링크
 *   - 구분선 "또는"
 *   - SNS 4종 (카카오·네이버·애플·구글)
 *   - 게스트 시작
 *   - 약관 안내
 */

import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  Platform, ScrollView, KeyboardAvoidingView, Image,
} from 'react-native';
// react-native의 SafeAreaView는 Android에서 무동작 → safe-area-context 사용 (하단 겹침 방지)
import { SafeAreaView } from 'react-native-safe-area-context';
import { notify } from '../../src/utils/dialog';
import { toast } from '../../src/utils/toast';
import { track, EVENT } from '../../src/utils/analytics';
import { useRouter } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { ensureSocialSdks, GOOGLE_WEB_CLIENT_ID, GOOGLE_IOS_CLIENT_ID } from '../../src/lib/socialInit';
import { Colors, Typography, Spacing, Radius } from '../../src/constants/tokens';
import { useAppStore } from '../../src/store/useAppStore';
import {
  AppleLogo, GoogleLogo, KakaoLogo, NaverLogo,
} from '../../src/components/common/SnsLogos';
import { isNaverLoginEnabled, signInWithNaver } from '../../src/lib/naverLogin';
import { shouldSelectKakaoAccount, clearKakaoSelectAccount } from '../../src/lib/socialSession';
import { supabase } from '../../src/lib/supabase';
import { serverConsentState } from '../../src/lib/consent';
import { reportError } from '../../src/utils/errorReporter';

import { IS_REAL_AUTH } from '../../src/config/env';
import { TextField } from '../../src/components/common/TextField';
import { AUTH, GREET, VALID } from '../../src/constants/messages';
import { isValidEmail } from '../../src/utils/email';

/**
 * 구글 로그인에 필요한 클라이언트 ID.
 *
 * 안드로이드는 웹 클라이언트 ID 하나로 동작하지만, **iOS는 iOS용 클라이언트 ID가 따로 있어야 한다.**
 * 없으면 로그인 시트가 뜨자마자 실패한다(사용자에겐 이유가 안 보인다).
 * 그래서 iOS에서는 ID가 채워졌을 때만 구글 버튼을 내보낸다 — 데드엔드를 만들지 않는 쪽이 낫다.
 *
 * iOS 설정은 2026-09-20에 끝났다(둘 다 있어야 동작한다):
 *   ① eas.json의 preview-real·ios-sim·production env에 EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
 *   ② app.json 플러그인의 iosUrlScheme = 역순 클라이언트 ID(com.googleusercontent.apps.…)
 * 구글 클라우드 프로젝트 DogEar(dogear-502211) > 사용자 인증 정보 > "DogEar iOS" 클라이언트.
 * 아래 가드는 그대로 둔다 — 키가 빠진 빌드에서 버튼이 데드엔드가 되는 걸 막는다.
 */
const GOOGLE_READY = !!GOOGLE_WEB_CLIENT_ID && (Platform.OS !== 'ios' || !!GOOGLE_IOS_CLIENT_ID);

// 구글·카카오 SDK 초기화는 src/lib/socialInit 한 곳에서 한다(세션 정리 경로도 같은 함수를 쓴다)
ensureSocialSdks();

// ─── SNS 버튼 (정확한 로고) ────────────────────────────────
function SnsBubble({
  onPress, bgColor, logo, ariaLabel,
}: {
  onPress: () => void;
  bgColor: string;
  logo: React.ReactNode;
  ariaLabel: string;
}) {
  return (
    <TouchableOpacity
      style={[s.snsBubble, { backgroundColor: bgColor }]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityLabel={ariaLabel}
    >
      {logo}
    </TouchableOpacity>
  );
}

// ─── 메인 컴포넌트 ────────────────────────────────────────
/**
 * 소셜 로그인 실패를 서버에 남긴다 — 10/15 스토어 설치본에서 구글·카카오 로그인이 전부 막혔는데
 * (Play 앱 서명 SHA-1 미등록) 기록이 하나도 없어 사용자 제보로만 알았다. 공급자·단계·오류 코드만 담는다.
 */
function reportAuthFailure(provider: string, stage: string, e?: any) {
  const code = e?.code ?? e?.status ?? '';
  const msg = String(e?.message ?? e ?? '').slice(0, 200);
  reportError(new Error(`login ${provider} ${stage} failed ${code} ${msg}`.trim()), 'handled');
}

export default function LoginScreen() {
  const router  = useRouter();
  const login   = useAppStore(s => s.login);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);
  // 네이버는 서버 스위치로 켠다(검수 통과 전엔 꺼 둠). 앱 시작 때 미리 읽어 둔 값으로 바로 그리고
  // (버튼이 늦게 뜨지 않게), 화면이 열리면 뒤에서 한 번 더 확인한다. 읽기에 실패하면 마지막 값을 유지한다.
  // ⚠️ 화면이 열리는 순간의 값으로 고정한다 — 보는 도중 버튼이 생기거나 사라지면 안 된다(카카오·구글·네이버는 한 세트).
  //    뒤에서 다시 읽은 값은 저장만 하고 다음에 이 화면을 열 때 반영한다. 끈 스위치는 서버(naver-auth)가 막는다.
  const [naverOn] = useState(() => IS_REAL_AUTH && Platform.OS !== 'web' && useAppStore.getState().naverLoginEnabled === true);
  useEffect(() => {
    if (!IS_REAL_AUTH || Platform.OS === 'web') return;
    isNaverLoginEnabled().then(on => useAppStore.getState().setNaverLoginEnabled(on)).catch(() => {});
  }, []);

  // 인증 완료 후 라우팅
  //  - 동의 이력이 없으면(신규) → consent → dog-setup → tabs 온보딩
  //  - 있으면(재로그인) → 홈으로. 강아지는 useAuth가 비동기로 복원하며,
  //    없더라도 홈에서 등록을 유도하므로 dog-setup으로 강제 튕기지 않는다.
  //  ⚠️ 렌더 시점의 stale 값이 아니라 최신 store 상태로 판단.
  const proceedAfterAuth = async (provider: string = 'guest') => {
    login();
    track(EVENT.login_completed, { screen_name: 'login', provider });

    // 신규/기존 판별은 '서버의 동의 이력'을 기준으로 한다.
    //  · 로컬(zustand)로 판단하면 재설치 시 이력이 날아가 매번 온보딩으로 튕겼다.
    //  · 반대로 무조건 홈으로 보내면 소셜 신규 가입자가 법정 필수 동의를 건너뛴다.
    //  · 게스트/DEV 모드는 Supabase 세션이 없으므로 자연히 홈으로 빠진다.
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace('/(tabs)'); return; }

      const meta: any = user.user_metadata ?? {};
      // 이메일 앞부분(fbdprj 등)은 이름이 아니다 — 넣지 않는다.
      // 쓸 이름이 없으면 GREET이 이름 없이 인사한다.
      const name = meta.nickname || meta.name || meta.full_name || null;

      // 스플래시와 같은 기준(src/lib/consent) — 판별 로직을 한 곳에 둔다
      const consent = await serverConsentState();
      useAppStore.getState().setServerConsentOk(consent === 'agreed');
      // 프로필(user·강아지)은 onAuthStateChange 다음 틱에 불러온다 — 그 전에 홈으로 가면
      // '강아지 없음' 화면이 잠깐 보인다. 최대 4초까지 기다린다(적대 검증 10/17).
      for (let i = 0; i < 40 && !useAppStore.getState().user; i++) {
        await new Promise(r => setTimeout(r, 100));
      }
      if (consent === 'missing') {
        toast(GREET.new(name));
        router.replace('/(auth)/consent');
        return;
      }
      toast(GREET.returning(name));
      router.replace('/(tabs)');
    } catch (e: any) {
      // 조회 실패로 로그인 자체를 막지는 않는다 — 대신 서버에 남긴다
      reportError(new Error(`post-auth routing error: ${e?.message ?? e}`), 'handled');
      router.replace('/(tabs)');
    }
  };

  // 이메일 로그인
  const handleEmailLogin = async () => {
    const trimmed = email.trim();
    // 입력 문제는 필드 옆에서 알린다(§2.1-1) — 두 칸을 한 번에 검사해야 왕복이 없다
    const nextEmailError = !trimmed ? VALID.required('이메일') : !isValidEmail(trimmed) ? VALID.email : '';
    const nextPwError = !password ? VALID.password : '';
    setEmailError(nextEmailError);
    setPwError(nextPwError);
    if (nextEmailError || nextPwError) return;

    setBusy(true);
    try {
      if (!IS_REAL_AUTH) {
        // DEV_SEED 모드: 즉시 통과
        proceedAfterAuth();
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({ email: trimmed, password });
      if (error) {
        // Supabase 원문(영문·기술용어)을 그대로 띄우지 않는다(§3.0 금지)
        notify(AUTH.emailFailed);
        return;
      }
      proceedAfterAuth();
    } catch {
      notify(AUTH.emailFailed);
    } finally {
      setBusy(false);
    }
  };

  // Apple 로그인
  const handleAppleLogin = async () => {
    if (Platform.OS !== 'ios' || !IS_REAL_AUTH) {
      proceedAfterAuth();
      return;
    }
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      // 토큰 미수신·교환 실패·예외 — 사용자 입장에선 전부 같은 "로그인 실패"다(§4.2)
      if (!credential.identityToken) {
        notify(AUTH.socialFailed('Apple'));
        return;
      }
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: credential.identityToken,
      });
      if (error) { reportAuthFailure('apple', 'supabase', error); notify(AUTH.socialFailed('Apple')); return; }
      proceedAfterAuth();
    } catch (e: any) {
      if (e?.code === 'ERR_REQUEST_CANCELED') return;   // 사용자가 직접 취소 → 침묵
      reportAuthFailure('apple', 'sdk', e);
      notify(AUTH.socialFailed('Apple'));
    }
  };

  // Google 로그인
  const handleGoogleLogin = async () => {
    if (!IS_REAL_AUTH || Platform.OS === 'web') { proceedAfterAuth(); return; }
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const userInfo = await GoogleSignin.signIn();
      const idToken = (userInfo as any).idToken ?? (userInfo as any).data?.idToken;
      if (!idToken) { reportAuthFailure('google', 'no-idtoken'); notify(AUTH.socialFailed('구글')); return; }
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
      if (error) { reportAuthFailure('google', 'supabase', error); notify(AUTH.socialFailed('구글')); return; }
      proceedAfterAuth();
    } catch (e: any) {
      if (e?.code === statusCodes.SIGN_IN_CANCELLED) return;   // 사용자가 직접 취소 → 침묵
      if (e?.code === statusCodes.IN_PROGRESS) return;
      if (e?.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        notify(AUTH.playServices);
        return;
      }
      reportAuthFailure('google', 'sdk', e);
      notify(AUTH.socialFailed('구글'));
    }
  };

  // 카카오 로그인
  const handleKakaoLogin = async () => {
    if (!IS_REAL_AUTH || Platform.OS === 'web') { proceedAfterAuth(); return; }
    try {
      // @react-native-kakao/user: 네이티브 로그인 → idToken(OIDC) 획득
      //  ⚠️ idToken 반환은 카카오 개발자센터에서 OpenID Connect 활성화가 전제.
      //     구글/애플과 동일한 signInWithIdToken 경로로 통일 (엣지펑션 브리지 제거).
      const { login } = await import('@react-native-kakao/user');
      // 직접 로그아웃한 다음 첫 로그인만 계정 선택 — 평소엔 카카오톡 간편 로그인(src/lib/socialSession.ts)
      // ⚠️ 안드로이드는 계정 선택(카카오 웹 로그인)을 쓰지 않는다(2026-11-18 실기기).
      //    스토어 빌드 vc17 이하 매니페스트에 웹 로그인 복귀 주소(kakao{앱키}://oauth)를 받는
      //    AuthCodeHandlerActivity가 없어서, '계속하기'를 눌러도 Chrome이 "탐색할 수 없음"으로 멈춘다.
      //    app.json 카카오 플러그인에 android.authCodeHandlerActivity: true를 켠 빌드가 나가면 이 가드를 지운다.
      const canUseKakaoAccountLogin = Platform.OS === 'ios';
      const selectAccount = canUseKakaoAccountLogin && await shouldSelectKakaoAccount();
      const result = await login(selectAccount ? { useKakaoAccountLogin: true, prompts: ['SelectAccount'] } : undefined);
      const idToken = (result as any).idToken;
      if (!idToken) { reportAuthFailure('kakao', 'no-idtoken'); notify(AUTH.socialFailed('카카오')); return; }
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'kakao', token: idToken });
      if (error) { reportAuthFailure('kakao', 'supabase', error); notify(AUTH.socialFailed('카카오')); return; }
      if (selectAccount) await clearKakaoSelectAccount();
      proceedAfterAuth();
    } catch (e: any) {
      if (e?.code === 'E_CANCELLED_OPERATION' || /cancel/i.test(e?.message ?? '')) return;   // 취소 → 침묵
      reportAuthFailure('kakao', 'sdk', e);
      notify(AUTH.socialFailed('카카오'));
    }
  };

  /*
   * 네이버 로그인 — 서버 경유 웹 로그인(2026-10-17). 앱은 client secret을 갖지 않는다.
   * 예전 SDK 방식은 secret이 번들에 박히고 토큰 audience를 검증할 수 없어 보류했었다(SEC-07).
   * 흐름·보안 근거: src/lib/naverLogin.ts, supabase/functions/naver-auth.
   */
  const naverBusy = React.useRef(false);
  const handleNaverLogin = async () => {
    if (!IS_REAL_AUTH || Platform.OS === 'web') { proceedAfterAuth(); return; }
    if (naverBusy.current) return;   // 두 번 누르면 'WebBrowser is already open'으로 가짜 실패가 난다
    naverBusy.current = true;
    try {
      const res = await signInWithNaver();
      if (res.ok) { proceedAfterAuth('naver'); return; }
      if (res.reason === 'cancelled') return;   // 취소 → 침묵
      reportAuthFailure('naver', res.detail ?? 'failed');
      notify(AUTH.socialFailed('네이버'));
    } catch (e: any) {
      reportAuthFailure('naver', 'exception', e);
      notify(AUTH.socialFailed('네이버'));
    } finally {
      naverBusy.current = false;
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={s.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── 브랜드 (공식 로고: 마크 + 워드마크) ── */}
          <View style={s.brandArea}>
            <View style={s.logoRow}>
              <Image
                source={require('../../assets/logo-mark.png')}
                style={s.logoMark}
                resizeMode="contain"
                accessibilityLabel="DogEar 로고"
              />
              <Image
                source={require('../../assets/logo-wordmark.png')}
                style={s.logoWordmark}
                resizeMode="contain"
                accessibilityLabel="DogEar"
              />
            </View>
            <Text style={s.slogan}>
              우리 아이의 산책 기록을{'\n'}
              <Text style={s.sloganHighlight}>지도로 남겨요</Text>
            </Text>
          </View>

          {/* ── 간편 로그인 (SNS 우선) ── */}
          <Text style={s.snsHeading}>간편하게 시작하기</Text>
          <View style={s.snsRow}>
            <SnsBubble
              onPress={handleKakaoLogin}
              bgColor="#FEE500"
              logo={<KakaoLogo size={22} />}
              ariaLabel="카카오로 시작하기"
            />
            {/* 구글: 필요한 클라이언트 ID가 모두 채워진 경우에만 노출 — 미설정 시 100% 실패(DEVELOPER_ERROR)라
                버튼을 숨겨 데드엔드 방지. iOS는 iOS용 ID까지 있어야 한다(위 GOOGLE_READY 주석 참고). */}
            {GOOGLE_READY && (
              <SnsBubble
                onPress={handleGoogleLogin}
                bgColor="#FFFFFF"
                logo={<GoogleLogo size={22} />}
                ariaLabel="구글로 시작하기"
              />
            )}
            {naverOn && (
              <SnsBubble
                onPress={handleNaverLogin}
                bgColor="#03C75A"
                logo={<NaverLogo size={22} />}
                ariaLabel="네이버로 시작하기"
              />
            )}
            {Platform.OS !== 'android' && (
              <SnsBubble
                onPress={handleAppleLogin}
                bgColor="#000000"
                logo={<AppleLogo size={22} />}
                ariaLabel="애플로 시작하기"
              />
            )}
          </View>

          {/* ── 또는 이메일 ── */}
          <View style={s.dividerRow}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>또는 이메일로</Text>
            <View style={s.dividerLine} />
          </View>

          {/* ── 이메일 / 비밀번호 ── */}
          <View style={s.formArea}>
            <TextField
              label="이메일"
              placeholder="name@example.com"
              value={email}
              onChangeText={(t) => { setEmail(t); if (emailError) setEmailError(''); }}
              error={emailError}
              valid={isValidEmail(email)}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              textContentType="emailAddress"
              autoComplete="email"
              returnKeyType="next"
            />
            <TextField
              label="비밀번호"
              placeholder="비밀번호 입력"
              value={password}
              onChangeText={(t) => { setPassword(t); if (pwError) setPwError(''); }}
              error={pwError}
              secureTextEntry
              editable={!busy}
              textContentType="password"
              autoComplete="password"
              returnKeyType="done"
              onSubmitEditing={handleEmailLogin}
            />

            <TouchableOpacity
              style={[s.primaryBtn, busy && s.primaryBtnBusy]}
              onPress={handleEmailLogin}
              activeOpacity={0.88}
              disabled={busy}
            >
              <Text style={s.primaryBtnText}>{busy ? '로그인 중…' : '이메일로 로그인'}</Text>
            </TouchableOpacity>

            <View style={s.formLinks}>
              <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')}>
                <Text style={s.linkText}>비밀번호 찾기</Text>
              </TouchableOpacity>
              <View style={s.linkSep} />
              <TouchableOpacity onPress={() => router.push('/(auth)/signup')}>
                <Text style={[s.linkText, s.linkStrong]}>이메일로 가입하기</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ── 약관 링크 (간결하게 링크만) ── */}
          <Text style={s.disclaimer}>
            <Text style={s.disclaimerLink} onPress={() => router.push('/(legal)/terms')}>이용약관</Text>
            {' · '}
            <Text style={s.disclaimerLink} onPress={() => router.push('/(legal)/privacy-policy')}>개인정보 처리방침</Text>
            {' · '}
            <Text style={s.disclaimerLink} onPress={() => router.push('/(legal)/location-terms')}>위치기반서비스 약관</Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── 스타일 ──────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFFFFF' },
  scrollContent: {
    paddingHorizontal: Spacing[24],
    paddingTop: Spacing[32],
    paddingBottom: Spacing[40],
  },

  // 브랜드
  brandArea: { gap: Spacing[12], marginBottom: Spacing[32] },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing[8] },
  logoMark:     { width: 34, height: 35 },   // 마크 비율 403:412
  logoWordmark: { width: 79, height: 26 },   // 워드마크 비율 511:168
  slogan: { fontSize: 22, fontWeight: '500', color: Colors.text.secondary, lineHeight: 32 },
  sloganHighlight: { fontSize: 26, fontWeight: '800', color: Colors.brand.primary },

  // 폼
  formArea: { gap: Spacing[10], marginBottom: Spacing[24] },
  primaryBtn: {
    height: 52,
    borderRadius: Radius.round,
    backgroundColor: Colors.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing[6],
  },
  primaryBtnBusy: { backgroundColor: Colors.brand.primaryLight },
  primaryBtnText: { ...Typography.title.s, color: '#FFFFFF', fontWeight: '700' },

  formLinks: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing[12],
    marginTop: Spacing[6],
  },
  linkText: { ...Typography.label.m, color: Colors.text.secondary },
  linkStrong: { color: Colors.brand.primary, fontWeight: '700' },
  linkSep: { width: 1, height: 12, backgroundColor: Colors.border.default },

  // 구분선
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing[12],
    marginTop: Spacing[8],
    marginBottom: Spacing[16],
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border.default },
  dividerText: { ...Typography.caption, color: Colors.text.tertiary, fontWeight: '500' },

  // SNS 버블
  snsHeading: {
    ...Typography.label.l,
    fontWeight: '600',
    color: Colors.text.secondary,
    textAlign: 'center',
    marginBottom: Spacing[14],
  },
  snsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing[16],
    marginBottom: Spacing[4],
  },
  snsBubble: {
    width: 50, height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },


  // 약관
  disclaimer: {
    ...Typography.caption,
    color: Colors.text.tertiary,
    textAlign: 'center',
    lineHeight: 18,
  },
  disclaimerLink: { color: Colors.text.secondary, textDecorationLine: 'underline' },
});
