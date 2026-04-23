import type {
  BillingOverview,
  BillingOrderSummary,
  BillingPlanId,
  BillingPlanSummary,
} from '@comfyremote/shared';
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
import { TextField } from '../components/TextField';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type PaymentMethod = 'WECHAT' | 'ALIPAY' | 'BANK_TRANSFER' | 'MANUAL';

const PAYMENT_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'MANUAL', label: '人工审核' },
  { value: 'WECHAT', label: '微信' },
  { value: 'ALIPAY', label: '支付宝' },
  { value: 'BANK_TRANSFER', label: '银行转账' },
];

export function BillingScreen({ navigation }: StackScreenProps<'Billing'>) {
  const queryClient = useQueryClient();
  const [selectedPlanId, setSelectedPlanId] = React.useState<BillingPlanId>('pro_internal_90d');
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('MANUAL');
  const [paymentAccount, setPaymentAccount] = React.useState('');
  const [remark, setRemark] = React.useState('');

  const billingQuery = useQuery({
    queryKey: ['billing', 'mobile'],
    queryFn: () => apiFetch<BillingOverview>('/billing/me'),
    refetchInterval: 30_000,
  });

  const plansQuery = useQuery({
    queryKey: ['billing', 'plans'],
    queryFn: () => apiFetch<BillingPlanSummary[]>('/billing/plans'),
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<BillingOrderSummary>('/billing/orders', {
        method: 'POST',
        body: {
          planId: selectedPlanId,
          paymentMethod,
          paymentAccount: paymentAccount.trim() || undefined,
          remark: remark.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success('充值申请已提交', '管理员确认后会通过站内消息通知你。');
      setPaymentAccount('');
      setRemark('');
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
    onError: (error) => {
      toast.error('提交失败', getErrorMessage(error));
    },
  });

  const overview = billingQuery.data;
  const status = overview?.status;
  const plans = plansQuery.data ?? [];
  const pendingOrder =
    overview?.recentOrders.find((order) => order.status === 'PENDING') ?? null;

  React.useEffect(() => {
    if (!plans.length) return;
    if (!plans.some((plan) => plan.id === selectedPlanId)) {
      setSelectedPlanId(plans[0].id);
    }
  }, [plans, selectedPlanId]);

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              (billingQuery.isFetching && !billingQuery.isPending) ||
              (plansQuery.isFetching && !plansQuery.isPending)
            }
            onRefresh={() => {
              billingQuery.refetch();
              plansQuery.refetch();
            }}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.28)', 'rgba(16, 28, 49, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>订阅与资格</Text>
          <Text style={styles.heroTitle}>
            {status?.isPaidActive ? '当前账号已开通订阅资格' : '升级订阅以解锁更多能力'}
          </Text>
          <Text style={styles.heroDesc}>
            不同订阅等级会开放不同 AI 模型、额度和高阶功能。标准订阅适合日常使用，高级订阅适合需要
            Pro 模型和更高配额的用户。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat
              label="当前订阅"
              value={status ? PLAN_TIER_LABELS[status.currentPlanTier] : '免费'}
            />
            <HeroStat
              label="节点上传"
              value={status?.canSubmitCustomNodes ? '可申请' : '未开放'}
            />
            <HeroStat label="待确认订单" value={pendingOrder ? '1' : '0'} />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="当前状态" />
          <CardBody>
            {billingQuery.isPending ? (
              <Text style={styles.hint}>正在加载订阅信息...</Text>
            ) : !overview ? (
              <EmptyState
                icon="i"
                title="暂时无法读取订阅信息"
                description="请稍后刷新重试。"
              />
            ) : (
              <>
                <InfoRow
                  label="订阅等级"
                  value={status ? PLAN_TIER_LABELS[status.currentPlanTier] : '免费'}
                />
                <InfoRow label="资格状态" value={status?.isPaidActive ? '已生效' : '未生效'} />
                <InfoRow label="到期时间" value={formatDate(status?.planExpiresAt)} />
                <InfoRow label="最近开通" value={formatDate(status?.activeGrantCreatedAt)} />
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="选择订阅方案" />
          <CardBody>
            {pendingOrder ? (
              <View style={styles.pendingBox}>
                <View style={styles.pendingHead}>
                  <Ionicons name="time-outline" size={18} color={colors.warning} />
                  <Text style={styles.pendingTitle}>你有待确认的充值订单</Text>
                </View>
                <Text style={styles.pendingText}>
                  {pendingOrder.title} · {pendingOrder.currency} {(pendingOrder.amountCents / 100).toFixed(2)}
                </Text>
                <Text style={styles.pendingMeta}>提交时间：{formatDate(pendingOrder.createdAt)}</Text>
                <Button
                  title="查看消息中心"
                  variant="secondary"
                  size="sm"
                  onPress={() => navigation.navigate('MessageCenter')}
                />
              </View>
            ) : plansQuery.isPending ? (
              <Text style={styles.hint}>正在加载订阅方案...</Text>
            ) : plans.length === 0 ? (
              <EmptyState
                icon="i"
                title="暂无可购买的订阅方案"
                description="管理员稍后配置后会在这里显示。"
              />
            ) : (
              <>
                <Text style={styles.sectionHint}>
                  标准订阅开放常规模型和基础 AI 能力；高级订阅额外开放硅基流动 Pro 模型与更高每日配额。
                </Text>

                <View style={styles.planList}>
                  {plans.map((plan) => {
                    const selected = plan.id === selectedPlanId;
                    return (
                      <Pressable
                        key={plan.id}
                        onPress={() => setSelectedPlanId(plan.id)}
                        style={[styles.planCard, selected && styles.planCardActive]}
                      >
                        <View style={styles.planHead}>
                          <Text style={styles.planTitle}>{plan.name}</Text>
                          {plan.recommended ? (
                            <View style={styles.recommendBadge}>
                              <Text style={styles.recommendText}>推荐</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.planPrice}>
                          {plan.currency} {(plan.amountCents / 100).toFixed(2)}
                        </Text>
                        <Text style={styles.planDesc}>{plan.description}</Text>
                        <Text style={styles.planMeta}>
                          {PLAN_TIER_LABELS[plan.planTier]} · {plan.durationDays} 天
                        </Text>
                        <View style={styles.featureList}>
                          {plan.features.map((feature) => (
                            <FeatureLine key={feature} text={feature} />
                          ))}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                <PaymentPills value={paymentMethod} onChange={setPaymentMethod} />

                <TextField
                  label="付款账号或备注标识"
                  value={paymentAccount}
                  onChangeText={setPaymentAccount}
                  placeholder="可填写付款账号、转账备注或联系人"
                  autoCapitalize="none"
                />

                <TextField
                  label="补充说明"
                  value={remark}
                  onChangeText={setRemark}
                  placeholder="例如：需要开通高级模型、用于团队内测等"
                  multiline
                  numberOfLines={4}
                />

                <Button
                  title={createOrderMutation.isPending ? '提交中...' : '提交充值申请'}
                  loading={createOrderMutation.isPending}
                  onPress={() => createOrderMutation.mutate()}
                  disabled={!selectedPlanId}
                />
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="订阅说明" />
          <CardBody>
            <RuleLine text="免费账号不可上传自定义节点，也无法申请节点审核。" />
            <RuleLine text="标准订阅可使用普通模型，并可申请受审核的自定义节点能力。" />
            <RuleLine text="高级订阅解锁 Pro 模型、更高 AI 配额和更强分析能力。" />
            <RuleLine text="充值申请提交后需要管理员确认，结果会通过站内消息通知。" />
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

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function FeatureLine({ text }: { text: string }) {
  return (
    <View style={styles.featureLine}>
      <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

function RuleLine({ text }: { text: string }) {
  return (
    <View style={styles.featureLine}>
      <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

function PaymentPills({
  value,
  onChange,
}: {
  value: PaymentMethod;
  onChange: (value: PaymentMethod) => void;
}) {
  return (
    <View style={styles.paymentRow}>
      {PAYMENT_OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.paymentPill, active && styles.paymentPillActive]}
          >
            <Text style={[styles.paymentPillText, active && styles.paymentPillTextActive]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function formatDate(value?: string | null) {
  if (!value) return '-';
  return new Date(value).toLocaleString();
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
  eyebrow: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.muted,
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
  },
  heroStatValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: spacing.xs,
  },
  hint: {
    ...typography.body,
    color: colors.muted,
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
  sectionHint: {
    ...typography.body,
    color: colors.muted,
    lineHeight: 20,
  },
  pendingBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  pendingHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pendingTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  pendingText: {
    ...typography.body,
    color: colors.foreground,
  },
  pendingMeta: {
    ...typography.small,
    color: colors.muted,
  },
  planList: {
    gap: spacing.md,
  },
  planCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.cardAlt,
  },
  planCardActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(91, 124, 255, 0.12)',
  },
  planHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  planTitle: {
    ...typography.h3,
    color: colors.foreground,
    flex: 1,
  },
  recommendBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.successBg,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  recommendText: {
    ...typography.small,
    color: colors.success,
    fontWeight: '600',
  },
  planPrice: {
    ...typography.h2,
    color: colors.foreground,
  },
  planDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 20,
  },
  planMeta: {
    ...typography.small,
    color: colors.muted,
  },
  featureList: {
    gap: spacing.xs,
  },
  featureLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  featureText: {
    ...typography.body,
    color: colors.mutedStrong,
    flex: 1,
    lineHeight: 20,
  },
  paymentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  paymentPill: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  paymentPillActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(91, 124, 255, 0.16)',
  },
  paymentPillText: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  paymentPillTextActive: {
    color: colors.foreground,
    fontWeight: '600',
  },
});
