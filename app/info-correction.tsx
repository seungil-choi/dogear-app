/**
 * 장소 정보 수정 제안 화면
 *
 * 어드민 IA "신고 > 정보 수정 제안" 큐로 들어가는 입력 채널.
 *
 * 라우팅 파라미터:
 *   spot_id: string
 *
 * ⚠️ **대표 사진 제안은 여기 없다.** app/suggest-photo.tsx로 분리했다(2026-09-05).
 *    이 화면은 「어떤 정보가 잘못됐나요?」를 묻고 「폐쇄/존재하지 않음」을 나란히 놓는다.
 *    사진을 나눠주려는 사람에게 잘못을 묻는 꼴이라 성격이 맞지 않았다.
 *
 * 사용자는 어느 항목이 잘못되었는지 + 어떻게 수정해야 하는지 적어 제출.
 * 운영자는 어드민에서 기존 값 ↔ 제안 값을 비교 후 반영/반려.
 */

import React, { useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, TextInput,
  StyleSheet, KeyboardAvoidingView, Platform,
} from 'react-native';
import { toast } from '../src/utils/toast';
import { track, EVENT } from '../src/utils/analytics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Spacing, Radius, Layout } from '../src/constants/tokens';
import { Icon } from '../src/components/common/Icon';
import { useAppStore } from '../src/store/useAppStore';

/**
 * 제안 항목 (2026-10-20 개편)
 *
 * 예전 항목(장소명·카테고리·주소·폐쇄·기타)은 운영 데이터 기준이었다. 그런데 주소는
 * 공공데이터라 틀릴 일이 거의 없고, 견주가 실제로 가서 "다르다"고 느끼는 건 소개글·
 * 편의시설·반려견 규칙 쪽이다. 장소 상세에 보이는 정보 순서대로 다시 짰다.
 *
 * ⚠️ 장소 분위기는 항목에 없다 — 운영자가 쓴 값이 아니라 발도장 태그를 모은 숫자라
 *    고칠 대상이 아니다. 다르게 느꼈다면 발도장을 남기면 된다.
 * ⚠️ key는 DB 제약(edit_suggestions_field_check)과 어드민 FIELD_LABEL에 그대로 쓰인다.
 *    'closed'는 어드민에서 반영하면 장소가 숨김으로 바뀐다(admin_apply_edit_suggestion).
 *    나머지 새 항목은 자동 반영 대상이 없어, 운영자가 장소를 직접 고친 뒤 제안을 닫는다.
 */
type FieldKey = 'description' | 'facilities' | 'pet_rules' | 'closed' | 'basic_info' | 'other';

const FIELDS: {
  key: FieldKey; label: string; desc: string;
  /** 입력란 제목·예시. null이면 입력란 없이 추가 설명만 받는다 */
  value: { label: string; placeholder: string } | null;
}[] = [
  { key: 'description', label: '소개글',        desc: '설명이 지금 모습과 맞지 않아요',
    value: { label: '올바른 소개', placeholder: '예: 잔디 구역은 공사 중이라 강변 길만 걸을 수 있어요' } },
  { key: 'facilities',  label: '편의시설',      desc: '음수대·그늘·벤치 등이 있거나 없어요',
    value: { label: '달라진 편의시설', placeholder: '예: 음수대가 없어졌어요 / 배변봉투함이 생겼어요' } },
  { key: 'pet_rules',   label: '반려견 규칙',   desc: '출입 금지, 목줄, 대형견 제한 등이 달라요',
    value: { label: '실제 규칙', placeholder: '예: 잔디밭은 반려견 출입 금지 표지판이 있어요' } },
  { key: 'closed',      label: '이용 불가',     desc: '폐업·공사·이전으로 지금 갈 수 없어요',
    value: null },
  { key: 'basic_info',  label: '이름·분류·전화', desc: '장소 이름이나 종류, 연락처가 틀려요',
    value: { label: '올바른 정보', placeholder: '예: 전화번호가 02-000-0000으로 바뀌었어요' } },
  { key: 'other',       label: '기타',          desc: '그 밖에 바로잡을 내용',
    value: { label: '수정 내용', placeholder: '수정할 내용을 적어주세요' } },
];

export default function InfoCorrectionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ spot_id?: string; entry?: string }>();
  const spotId = params.spot_id || '';
  const spots = useAppStore(s => s.spots);
  const suggestEdit = useAppStore(s => s.suggestEdit);

  const targetSpot = spots.find(s => s.spot_id === spotId);

  // 여러 항목을 함께 고른다 — 정보가 통째로 틀린 곳도 있다(10/20 승일님).
  // 고른 순서가 아니라 FIELDS 순서로 보여주고 저장한다.
  const [selected, setSelected] = useState<FieldKey[]>([]);
  const [values, setValues] = useState<Partial<Record<FieldKey, string>>>({});
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const picked = FIELDS.filter(f => selected.includes(f.key));
  const closedOnly = selected.includes('closed');

  /** '이용 불가'는 혼자만 — 갈 수 없는 곳의 소개글을 고치는 건 의미가 없다 */
  const toggle = (key: FieldKey) => {
    setSelected(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key);
      if (key === 'closed') return ['closed'];
      return [...prev.filter(k => k !== 'closed'), key];
    });
  };

  const canSubmit =
    picked.length > 0 &&
    !submitting &&
    !!spotId &&
    picked.every(f => !f.value || (values[f.key] ?? '').trim().length > 0);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      // 항목마다 한 건 — 어드민이 항목별로 '지금 값'과 비교해 반영·반려한다. 한 번에 넣어 일부만 남지 않게.
      await suggestEdit(picked.map(f => ({
        spot_id: spotId,
        field: f.key,
        proposed_value: f.value ? (values[f.key] ?? '').trim() : '',
        reason: reason.trim() || undefined,
      })));
      track(EVENT.place_suggestion_submitted, {
        screen_name: 'info_correction',
        place_id: spotId,
        suggestion_type: picked.map(f => f.key).join(','),
        // 장소 정보 제목 줄(inline)과 ⋯ 메뉴(menu) 중 어디서 왔는지 — 새 진입점 효과를 본다
        source_screen: params.entry === 'inline' ? 'spot_detail_inline' : 'spot_detail_menu',
      });
      toast.success('수정 제안을 접수했어요. 운영자가 검토할게요');
      router.back();
    } catch {
      track(EVENT.place_suggestion_submit_failed, {
        screen_name: 'info_correction',
        place_id: spotId,
      });
      toast.error('제안을 보내지 못했어요. 잠시 후 다시 시도해주세요');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      {/* 헤더 */}
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} hitSlop={8}>
          <Icon name="back" size={22} color={Colors.text.primary} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>정보 수정 제안</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={s.scroll}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* 대상 장소 */}
          {targetSpot && (
            <View style={s.targetCard}>
              <Icon name="location-filled" size={14} color={Colors.brand.primary} />
              <Text style={s.targetName} numberOfLines={1}>{targetSpot.name}</Text>
            </View>
          )}

          {/* 어떤 정보 — 칩, 여러 개. 예전 라디오 목록(설명 줄 포함)은 6개만으로 화면을 넘겨
              '제안하기'가 스크롤 밖으로 밀렸다. 처음엔 아무것도 고르지 않는다 — 미리 골라 두면
              확인 없이 그대로 보내 엉뚱한 항목으로 쌓인다. */}
          <Text style={s.sectionLabel}>어떤 정보가 다른가요?</Text>
          <View style={s.chipWrap}>
            {FIELDS.map(f => {
              const on = selected.includes(f.key);
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[s.chip, on && s.chipOn]}
                  onPress={() => toggle(f.key)}
                  activeOpacity={0.85}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityHint={f.desc}
                >
                  <Text style={[s.chipLabel, on && s.chipLabelOn]}>{f.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={s.chipDesc}>
            {closedOnly
              ? `${FIELDS.find(f => f.key === 'closed')!.desc} · 다른 항목과 함께 고를 수 없어요`
              : '해당하는 항목을 모두 골라주세요 (여러 개 가능)'}
          </Text>

          {/* 고칠 내용 — 고른 항목마다 하나씩. 제목·예시가 항목마다 다르다. '이용 불가'는 없다 */}
          {picked.filter(f => f.value).map(f => (
            <View key={f.key} style={s.field}>
              <Text style={s.sectionLabel}>
                {f.label} <Text style={s.valueSub}>· {f.value!.label}</Text>
              </Text>
              <TextInput
                style={[s.textInput, s.valueInput]}
                placeholder={f.value!.placeholder}
                placeholderTextColor={Colors.text.tertiary}
                value={values[f.key] ?? ''}
                onChangeText={(t) => setValues(v => ({ ...v, [f.key]: t }))}
                multiline
                maxLength={200}
                textAlignVertical="top"
                accessibilityLabel={`${f.label} ${f.value!.label}`}
              />
            </View>
          ))}

          {/* 추가 사유 */}
          <View style={s.field}>
            <Text style={s.sectionLabel}>추가 설명 (선택)</Text>
            <TextInput
              style={[s.textInput, s.textArea]}
              placeholder="예: 지난 주말에 다녀왔어요"
              placeholderTextColor={Colors.text.tertiary}
              value={reason}
              onChangeText={setReason}
              multiline
              maxLength={300}
              textAlignVertical="top"
            />
            <Text style={s.charCount}>{reason.length} / 300</Text>
          </View>

          <Text style={s.note}>
            제안 내용은 운영자가 검토 후 반영해요. 거짓 신고가 반복되면 사용에 제한이 생길 수 있어요.
          </Text>
        </ScrollView>

        {/* CTA */}
        <View style={s.footer}>
          <TouchableOpacity
            style={[s.cta, !canSubmit && s.ctaDisabled]}
            onPress={handleSubmit}
            disabled={!canSubmit}
            activeOpacity={0.88}
          >
            <Text style={s.ctaLabel}>{submitting ? '제출 중...' : '제안하기'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg.primary },
  scroll: { flex: 1 },
  content: { padding: Spacing[20], paddingBottom: 40 },

  header: {
    height: Layout.headerHeight,
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing[16],
    backgroundColor: Colors.bg.primary,
    borderBottomWidth: 1, borderBottomColor: Colors.border.default,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', ...Typography.title.m, color: Colors.text.primary },

  targetCard: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing[6],
    backgroundColor: Colors.brand.subtle,
    borderRadius: Radius.l,
    paddingHorizontal: Spacing[14], paddingVertical: Spacing[10],
    borderWidth: 1, borderColor: Colors.border.brand,
    marginBottom: Spacing[20],
  },
  targetName: { flex: 1, ...Typography.label.m, color: Colors.brand.primary, fontWeight: '700' },

  sectionLabel: { ...Typography.label.l, color: Colors.text.primary, marginBottom: Spacing[10], fontWeight: '700' },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing[6] },
  chip: {
    paddingHorizontal: Spacing[12], paddingVertical: Spacing[8],
    borderRadius: Radius.round,
    borderWidth: 1.5, borderColor: Colors.border.default,
    backgroundColor: Colors.surface.default,
  },
  chipOn: { borderColor: Colors.brand.primary, backgroundColor: Colors.brand.subtle },
  chipLabel: { ...Typography.label.m, color: Colors.text.primary },
  chipLabelOn: { color: Colors.brand.accent, fontWeight: '700' },
  valueSub: { ...Typography.label.m, color: Colors.text.tertiary, fontWeight: '400' },
  chipDesc: { ...Typography.caption, color: Colors.text.tertiary, marginTop: Spacing[8], marginBottom: Spacing[20] },

  field: { marginBottom: Spacing[20] },
  textInput: {
    height: 48,
    borderWidth: 1.5, borderColor: Colors.border.subtle,
    borderRadius: Radius.l,
    paddingHorizontal: Spacing[14],
    ...Typography.body.m,
    color: Colors.text.primary,
    backgroundColor: Colors.surface.default,
  },
  valueInput: {
    height: 72,
    paddingTop: Spacing[12],
    paddingBottom: Spacing[12],
  },
  textArea: {
    height: 100,
    paddingTop: Spacing[12],
    paddingBottom: Spacing[12],
  },
  charCount: { ...Typography.caption, color: Colors.text.tertiary, textAlign: 'right', marginTop: 4 },

  note: { ...Typography.caption, color: Colors.text.tertiary, lineHeight: 16, marginTop: Spacing[8] },

  footer: {
    paddingHorizontal: Spacing[20], paddingVertical: Spacing[16],
    borderTopWidth: 1, borderTopColor: Colors.border.subtle,
    backgroundColor: Colors.bg.primary,
  },
  cta: {
    height: 54, borderRadius: Radius.round,
    backgroundColor: Colors.brand.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  ctaDisabled: { backgroundColor: Colors.border.strong },
  ctaLabel: { ...Typography.title.m, color: '#FFFFFF' },
});
