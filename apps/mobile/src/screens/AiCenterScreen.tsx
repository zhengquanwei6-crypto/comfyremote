import type { AiEntitlementResponse, AiModelId } from '@comfyremote/shared';
import { PLAN_TIER_LABELS } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

export function AiCenterScreen({ navigation }: StackScreenProps<'AiCenter'>) {
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const isAdmin = me?.role === 'ADMIN';

  const entitlementQuery = useQuery({
    queryKey: ['ai', 'entitlement', 'mobile'],
    queryFn: () => apiFetch<AiEntitlementResponse>('/ai/entitlement'),
    refetchInterval: 30_000,
  });

  const updateModelMutation = useMutation({
    mutationFn: (defaultModelId: AiModelId) =>
      apiFetch<AiEntitlementResponse>('/ai/settings', {
        method: 'PATCH',
        body: { defaultModelId },
      }),
    onSuccess: (data) => {
      toast.success('默认 AI 模型已更新');
      queryClient.setQueryData(['ai', 'entitlement', 'mobile'], data);
    },
    onError: (error) => {
      toast.error('更新模型失败', getErrorMessage(error));
    },
  });

  const data = entitlementQuery.data;
  const quota = data?.quota;
  const selectedModelId = data?.selectedModelId ?? quota?.defaultModelId ?? null;
  const available = Boolean(data?.available);

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={entitlementQuery.isFetching && !entitlementQuery.isPending}
            onRefresh={() => entitlementQuery.refetch()}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={
            available
              ? ['rgba(91, 124, 255, 0.34)', 'rgba(15, 30, 54, 0.96)']
              : ['rgba(245, 158, 11, 0.26)', 'rgba(15, 30, 54, 0.96)']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroTop}>
            <View style={styles.heroIcon}>
              <Ionicons name="sparkles-outline" size={24} color={colors.primaryForeground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>AI 功能中心</Text>
              <Text style={styles.heroTitle}>
                {available ? '当前账号可使用 AI 增强能力' : '当前账号暂未开通 AI 功能'}
              </Text>
              <Text style={styles.heroDesc}>
                AI 功能会按订阅等级开放不同模型和额度。普通订阅使用标准模型，高级订阅解锁 Pro
                级模型与更高每日配额。
              </Text>
            </View>
          </View>

          <View style={styles.heroStats}>
            <HeroStat
              label="请求额度"
              value={`${quota?.dailyRequestsRemaining ?? 0}/${quota?.dailyRequestsLimit ?? 0}`}
            />
            <HeroStat
              label="Token 额度"
              value={`${formatNumber(quota?.dailyTokensRemaining ?? 0)}/${formatNumber(quota?.dailyTokensLimit ?? 0)}`}
            />
            <HeroStat label="可用模型" value={String(data?.models.length ?? 0)} />
          </View>

          {!available ? (
            <Button
              title="前往订阅页升级"
              onPress={() => navigation.navigate('Billing')}
              leftIcon={<Ionicons name="card-outline" size={16} color={colors.primaryForeground} />}
            />
          ) : null}
        </LinearGradient>

        <Card>
          <CardHeader title="当前资格" />
          <CardBody>
            {entitlementQuery.isPending ? (
              <Text style={styles.hint}>正在加载 AI 资格...</Text>
            ) : !data || !quota ? (
              <EmptyState
                icon="i"
                title="暂时无法读取 AI 资格"
                description="请稍后下拉刷新，或检查当前登录状态。"
              />
            ) : (
              <>
                <QuotaBar label="每日请求" used={quota.dailyRequestsUsed} limit={quota.dailyRequestsLimit} />
                <QuotaBar label="每日 Token" used={quota.dailyTokensUsed} limit={quota.dailyTokensLimit} />
                <InfoRow label="订阅等级" value={PLAN_TIER_LABELS[quota.planTier]} />
                <InfoRow
                  label="状态"
                  value={data.available ? '可用' : reasonLabel(data.reason)}
                />
                <InfoRow label="重置时间" value={new Date(quota.resetsAt).toLocaleString()} />
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={isAdmin ? '模型切换' : '当前可用模型'} />
          <CardBody>
            {!data?.models.length ? (
              <EmptyState
                icon="lock-closed-outline"
                title="暂无可用 AI 模型"
                description="升级订阅或联系管理员开通权限后，这里会显示对应模型列表。"
              />
            ) : (
              data.models.map((model) => {
                const active = selectedModelId === model.id;
                return (
                  <Pressable
                    key={model.id}
                    onPress={() => {
                      if (!isAdmin) return;
                      updateModelMutation.mutate(model.id);
                    }}
                    disabled={!isAdmin || updateModelMutation.isPending}
                    style={[styles.modelCard, active && styles.modelCardActive]}
                  >
                    <View style={styles.modelHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.modelTitle}>{model.label}</Text>
                        <Text style={styles.modelMeta}>
                          {model.provider} · {model.tier === 'ADMIN' ? '管理员' : PLAN_TIER_LABELS[model.tier]}
                        </Text>
                      </View>
                      {active ? (
                        <View style={styles.activeBadge}>
                          <Text style={styles.activeBadgeText}>当前默认</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.modelDesc}>{model.description}</Text>
                    {isAdmin ? (
                      <Text style={styles.modelHint}>管理员可点按切换默认模型，普通用户只展示可用列表。</Text>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="使用规则" />
          <CardBody>
            <RuleLine text="免费账号不提供 AI 调用额度，也不会显示受限模型。" />
            <RuleLine text="标准订阅开放普通 Gemini 与硅基流动常规模型。" />
            <RuleLine text="高级订阅开放 GLM 5.1、DeepSeek V3.2、MiniMax M2.5 等高阶模型。" />
            <RuleLine text="AI 服务异常时不会影响正常生图、任务查看和结果下载。" />
          </CardBody>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.heroStat}>
      <Text style={styles.heroStatValue}>{value}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

function QuotaBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(1, used / limit) : 0;
  return (
    <View style={styles.quotaWrap}>
      <View style={styles.quotaHeader}>
        <Text style={styles.quotaLabel}>{label}</Text>
        <Text style={styles.quotaValue}>
          {formatNumber(used)} / {formatNumber(limit)}
        </Text>
      </View>
      <View style={styles.quotaTrack}>
        <View style={[styles.quotaFill, { width: `${pct * 100}%` }]} />
      </View>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function RuleLine({ text }: { text: string }) {
  return (
    <View style={styles.ruleLine}>
      <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
      <Text style={styles.ruleText}>{text}</Text>
    </View>
  );
}

function reasonLabel(reason?: string): string {
  switch (reason) {
    case 'PLAN_REQUIRED':
      return '需要付费订阅';
    case 'AI_DAILY_REQUEST_LIMIT_REACHED':
      return '今日请求次数已用完';
    case 'AI_DAILY_TOKEN_LIMIT_REACHED':
      return '今日 Token 额度已用完';
    case 'LLM_DISABLED':
      return 'AI 功能已关闭';
    case 'LLM_API_KEY_MISSING':
      return 'AI 服务密钥缺失';
    default:
      return reason ?? '暂不可用';
  }
}

function formatNumber(value: number): string {
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '请稍后重试';
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  hero: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  heroTop: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  eyebrow: {
    ...typography.small,
    color: colors.mutedStrong,
    marginBottom: spacing.xs,
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.sm,
    lineHeight: 20,
  },
  heroStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStat: {
    flex: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
    gap: spacing.xs,
  },
  heroStatValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  hint: {
    ...typography.body,
    color: colors.muted,
  },
  quotaWrap: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  quotaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  quotaLabel: {
    ...typography.body,
    color: colors.foreground,
  },
  quotaValue: {
    ...typography.small,
    color: colors.muted,
  },
  quotaTrack: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  quotaFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoLabel: {
    ...typography.body,
    color: colors.muted,
  },
  infoValue: {
    ...typography.body,
    color: colors.foreground,
    flexShrink: 1,
    textAlign: 'right',
  },
  modelCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.cardAlt,
  },
  modelCardActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(91, 124, 255, 0.12)',
  },
  modelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  modelTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  modelMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  modelDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 20,
  },
  modelHint: {
    ...typography.small,
    color: colors.muted,
  },
  activeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.successBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  activeBadgeText: {
    ...typography.small,
    color: colors.success,
    fontWeight: '600',
  },
  ruleLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  ruleText: {
    ...typography.body,
    color: colors.mutedStrong,
    flex: 1,
    lineHeight: 20,
  },
});
