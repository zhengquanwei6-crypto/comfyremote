import type { JobDetail, WorkflowTemplateDetail } from '@comfyremote/shared';
import { ROLES } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, CardBody, CardHeader } from '../components/Card';
import { WorkflowForm } from '../components/WorkflowForm';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

export function WorkflowDetailScreen({
  route,
  navigation,
}: StackScreenProps<'WorkflowDetail'>) {
  const { workflowId, fromJobId } = route.params;
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const tplQuery = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => apiFetch<WorkflowTemplateDetail>(`/workflows/${workflowId}`),
  });

  const jobQuery = useQuery({
    queryKey: ['job', fromJobId],
    queryFn: () => apiFetch<JobDetail>(`/jobs/${fromJobId}`),
    enabled: Boolean(fromJobId),
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiFetch<void>(`/workflows/${workflowId}`, { method: 'DELETE' }),
    onSuccess: () => {
      haptics.success();
      toast.success('工作流已删除');
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      navigation.goBack();
    },
    onError: (error) => {
      haptics.error();
      toast.error('删除失败', getErrorMessage(error));
    },
  });

  const shareMutation = useMutation({
    mutationFn: (isShared: boolean) =>
      apiFetch<WorkflowTemplateDetail>(`/workflows/${workflowId}`, {
        method: 'PATCH',
        body: { isShared },
      }),
    onSuccess: (_, nextShared) => {
      haptics.success();
      toast.success(nextShared ? '已共享给所有用户' : '已取消共享');
      queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (error) => {
      haptics.error();
      toast.error('操作失败', getErrorMessage(error));
    },
  });

  const isAdmin = me?.role === ROLES.ADMIN;
  const canDelete = Boolean(
    me &&
      tplQuery.data &&
      (me.role === ROLES.ADMIN || tplQuery.data.createdById === me.id),
  );

  function confirmDelete() {
    if (!tplQuery.data) return;
    Alert.alert('删除工作流？', `“${tplQuery.data.name}” 将被停用，已提交任务不受影响。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => deleteMutation.mutate(),
      },
    ]);
  }

  const ready = Boolean(tplQuery.data) && (!fromJobId || Boolean(jobQuery.data));

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {tplQuery.isPending ? <Text style={styles.loading}>正在加载工作流...</Text> : null}
        {tplQuery.isError ? <Text style={styles.error}>无法加载工作流。</Text> : null}

        {tplQuery.data ? (
          <>
            <LinearGradient
              colors={['rgba(91, 124, 255, 0.26)', 'rgba(13, 28, 50, 0.96)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.hero}
            >
              <View style={styles.titleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroTitle}>{tplQuery.data.name}</Text>
                  <Text style={styles.heroDesc}>
                    {tplQuery.data.description ?? '暂无说明，下面可以直接填写参数并提交任务。'}
                  </Text>
                </View>
                <View style={styles.actionRow}>
                  {isAdmin ? (
                    <Pressable
                      onPress={() => shareMutation.mutate(!tplQuery.data!.isShared)}
                      hitSlop={10}
                      disabled={shareMutation.isPending}
                      style={[
                        styles.shareBtn,
                        tplQuery.data.isShared && styles.shareBtnActive,
                      ]}
                    >
                      <Ionicons
                        name={tplQuery.data.isShared ? 'share' : 'share-outline'}
                        size={18}
                        color={tplQuery.data.isShared ? colors.background : colors.primary}
                      />
                    </Pressable>
                  ) : null}
                  {canDelete ? (
                    <Pressable
                      onPress={confirmDelete}
                      hitSlop={10}
                      disabled={deleteMutation.isPending}
                      style={styles.deleteBtn}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <View style={styles.metaRow}>
                <InfoPill icon="layers-outline" label={`版本 ${tplQuery.data.version}`} />
                <InfoPill
                  icon={tplQuery.data.isShared ? 'globe-outline' : 'lock-closed-outline'}
                  label={tplQuery.data.isShared ? '共享模板' : '私有模板'}
                />
                <InfoPill icon="time-outline" label={`更新于 ${formatRelativeTime(tplQuery.data.updatedAt)}`} />
              </View>

              <View style={styles.statsRow}>
                <HeroStat label="总任务" value={String(tplQuery.data.usage.totalJobs)} />
                <HeroStat label="成功率" value={`${Math.round(tplQuery.data.usage.successRate * 100)}%`} />
                <HeroStat label="参数数" value={String(tplQuery.data.paramSchema.length)} />
              </View>
            </LinearGradient>

            {fromJobId ? (
              <Card>
                <CardBody>
                  <View style={styles.restoreBanner}>
                    <Ionicons name="refresh-outline" size={18} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.restoreTitle}>已载入上次参数</Text>
                      <Text style={styles.restoreDesc}>
                        当前表单会优先使用上一次运行时的参数，适合继续生成或微调。
                      </Text>
                    </View>
                  </View>
                </CardBody>
              </Card>
            ) : null}

            <Card>
              <CardHeader title="运行参数" />
              <CardBody>
                {ready ? (
                  <WorkflowForm
                    template={tplQuery.data}
                    initialValues={jobQuery.data?.params}
                    onSubmitted={(job) => {
                      navigation.replace('JobDetail', { jobId: job.id });
                    }}
                  />
                ) : (
                  <Text style={styles.loading}>正在载入上次任务参数...</Text>
                )}
              </CardBody>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoPill({
  icon,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
}) {
  return (
    <View style={styles.infoPill}>
      <Ionicons name={icon} size={13} color={colors.primary} />
      <Text style={styles.infoPillText}>{label}</Text>
    </View>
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

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '未知错误';
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  shareBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.primary,
    backgroundColor: 'rgba(91, 124, 255, 0.1)',
  },
  shareBtnActive: {
    backgroundColor: colors.primary,
  },
  deleteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.destructive,
    backgroundColor: colors.destructiveBg,
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    marginTop: 4,
    lineHeight: 21,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
  },
  infoPillText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
  },
  heroStatValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  restoreBanner: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  restoreTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  restoreDesc: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
    marginTop: 2,
  },
  loading: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  error: {
    ...typography.body,
    color: colors.destructive,
    textAlign: 'center',
  },
});
