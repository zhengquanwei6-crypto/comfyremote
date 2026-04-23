import type {
  BulkJobActionDto,
  BulkJobActionResult,
  JobStatus,
  JobSummary,
  ListJobsResponse,
} from '@comfyremote/shared';
import { JOB_STATUSES, ROLES, TERMINAL_JOB_STATUSES } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import type { TabsScreenProps } from '../navigation';
import { apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type FilterKey = 'ALL' | 'ACTIVE' | JobStatus;

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: 'ACTIVE', label: '进行中' },
  { key: JOB_STATUSES.SUCCEEDED, label: '成功' },
  { key: JOB_STATUSES.FAILED, label: '失败' },
  { key: JOB_STATUSES.CANCELLED, label: '已取消' },
];

function isTerminal(status: JobStatus): boolean {
  return TERMINAL_JOB_STATUSES.includes(status);
}

function isActive(status: JobStatus): boolean {
  return status === JOB_STATUSES.QUEUED || status === JOB_STATUSES.RUNNING;
}

function matches(job: JobSummary, filter: FilterKey): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'ACTIVE') return isActive(job.status);
  return job.status === filter;
}

export function JobListScreen({ navigation }: TabsScreenProps<'Jobs'>) {
  const me = useAuthStore((s) => s.me);
  const isAdmin = me?.role === ROLES.ADMIN;
  const queryClient = useQueryClient();
  const [filter, setFilter] = React.useState<FilterKey>('ALL');
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  const jobsQuery = useQuery({
    queryKey: ['jobs', isAdmin ? 'all' : 'mine'],
    refetchInterval: selectedIds.size > 0 ? false : 5_000,
    queryFn: () =>
      apiFetch<ListJobsResponse>('/jobs', {
        query: { limit: 50, ...(isAdmin ? { mineOnly: false } : {}) },
      }),
  });

  const jobs = jobsQuery.data?.items ?? [];
  const visibleJobs = jobs.filter((job) => matches(job, filter));
  const selectionMode = selectedIds.size > 0;

  const counts = React.useMemo(() => {
    const active = jobs.filter((job) => isActive(job.status)).length;
    return {
      total: jobs.length,
      active,
      succeeded: jobs.filter((job) => job.status === JOB_STATUSES.SUCCEEDED).length,
      failed: jobs.filter((job) => job.status === JOB_STATUSES.FAILED).length,
    };
  }, [jobs]);

  const selectedJobs = jobs.filter((job) => selectedIds.has(job.id));
  const selectedActiveIds = selectedJobs.filter((job) => isActive(job.status)).map((job) => job.id);
  const selectedTerminalIds = selectedJobs
    .filter((job) => isTerminal(job.status))
    .map((job) => job.id);

  const bulkCancel = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<BulkJobActionResult>('/jobs/bulk/cancel', {
        method: 'POST',
        body: { ids } satisfies BulkJobActionDto,
      }),
    onSuccess: (result) => {
      reportBulkResult('取消', result);
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => {
      toast.error('批量取消失败', getErrorMessage(error));
    },
  });

  const bulkDelete = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<BulkJobActionResult>('/jobs/bulk/delete', {
        method: 'POST',
        body: { ids } satisfies BulkJobActionDto,
      }),
    onSuccess: (result) => {
      reportBulkResult('删除', result);
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => {
      toast.error('批量删除失败', getErrorMessage(error));
    },
  });

  const clearQueue = useMutation({
    mutationFn: () => apiFetch<BulkJobActionResult>('/jobs/queue/clear', { method: 'POST' }),
    onSuccess: (result) => {
      if (result.succeeded.length === 0 && result.skipped.length === 0) {
        toast.info('当前队列已经为空');
      } else {
        reportBulkResult('清空', result);
      }
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => {
      toast.error('清空队列失败', getErrorMessage(error));
    },
  });

  function toggleSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handlePress(job: JobSummary) {
    if (selectionMode) {
      toggleSelection(job.id);
      return;
    }
    navigation.navigate('JobDetail', { jobId: job.id });
  }

  function handleLongPress(job: JobSummary) {
    haptics.medium();
    toggleSelection(job.id);
  }

  function reportBulkResult(action: string, result: BulkJobActionResult) {
    const ok = result.succeeded.length;
    const skipped = result.skipped.length;
    if (ok > 0 && skipped === 0) {
      toast.success(`已${action} ${ok} 个任务`);
      return;
    }
    if (ok > 0 && skipped > 0) {
      toast.info(`已${action} ${ok} 个，跳过 ${skipped} 个`, result.skipped[0]?.reason);
      return;
    }
    if (skipped > 0) {
      toast.error(`全部跳过，共 ${skipped} 个`, result.skipped[0]?.reason);
    }
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={jobsQuery.isFetching && !jobsQuery.isPending}
            onRefresh={() => jobsQuery.refetch()}
            tintColor={colors.muted}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.28)', 'rgba(16, 28, 49, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>{isAdmin ? '全站视角' : '我的运行'}</Text>
          <Text style={styles.heroTitle}>{isAdmin ? '任务总览' : '任务中心'}</Text>
          <Text style={styles.heroDesc}>
            这里聚合运行中、成功、失败和已取消任务。长按任务即可进入批量处理模式。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat label="总任务" value={String(counts.total)} />
            <HeroStat label="进行中" value={String(counts.active)} />
            <HeroStat label="失败" value={String(counts.failed)} />
          </View>
          <View style={styles.heroActions}>
            <Button
              title={`清空队列${counts.active ? ` (${counts.active})` : ''}`}
              size="sm"
              variant="secondary"
              disabled={counts.active === 0}
              loading={clearQueue.isPending}
              onPress={() =>
                Alert.alert('清空队列', `这会取消当前 ${counts.active} 个活跃任务。`, [
                  { text: '取消', style: 'cancel' },
                  { text: '确认清空', style: 'destructive', onPress: () => clearQueue.mutate() },
                ])
              }
            />
            {selectionMode ? (
              <Button
                title="退出选择"
                size="sm"
                variant="ghost"
                onPress={() => setSelectedIds(new Set())}
              />
            ) : null}
          </View>
        </LinearGradient>

        <View style={styles.filterRow}>
          {FILTERS.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => setFilter(item.key)}
              style={[styles.filterChip, filter === item.key && styles.filterChipActive]}
            >
              <Text style={[styles.filterChipText, filter === item.key && styles.filterChipTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {selectionMode ? (
          <View style={styles.bulkBar}>
            <Text style={styles.bulkText}>已选择 {selectedIds.size} 个任务</Text>
            <View style={styles.bulkActions}>
              <Button
                title="取消"
                size="sm"
                variant="secondary"
                disabled={selectedActiveIds.length === 0}
                loading={bulkCancel.isPending}
                onPress={() =>
                  Alert.alert('取消任务', `确认取消 ${selectedActiveIds.length} 个活跃任务吗？`, [
                    { text: '返回', style: 'cancel' },
                    { text: '确认取消', style: 'destructive', onPress: () => bulkCancel.mutate(selectedActiveIds) },
                  ])
                }
              />
              <Button
                title="删除"
                size="sm"
                variant="ghost"
                disabled={selectedTerminalIds.length === 0}
                loading={bulkDelete.isPending}
                onPress={() =>
                  Alert.alert('删除任务', `确认删除 ${selectedTerminalIds.length} 个已结束任务吗？`, [
                    { text: '返回', style: 'cancel' },
                    { text: '确认删除', style: 'destructive', onPress: () => bulkDelete.mutate(selectedTerminalIds) },
                  ])
                }
              />
            </View>
          </View>
        ) : null}

        {visibleJobs.length === 0 ? (
          <EmptyState
            icon="•"
            title="当前没有匹配的任务"
            description="试试切换筛选，或者先去工作流页提交一个新的生成任务。"
            actionLabel="前往工作流"
            onAction={() => navigation.navigate('Workflows')}
          />
        ) : (
          <View style={styles.listBlock}>
            {visibleJobs.map((job) => (
              <Pressable
                key={job.id}
                onPress={() => handlePress(job)}
                onLongPress={() => handleLongPress(job)}
                style={[
                  styles.jobCard,
                  selectedIds.has(job.id) && styles.jobCardSelected,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.jobHead}>
                  <Text style={styles.jobTitle}>
                    工作流 {job.workflowTemplateId.slice(0, 8)} · v{job.workflowVersion}
                  </Text>
                    {selectedIds.has(job.id) ? (
                      <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                    ) : null}
                  </View>
                  <Text style={styles.jobMeta}>
                    {formatRelativeTime(job.createdAt)} · 批次 {job.batchCount}
                    {isAdmin && job.userEmail ? ` · ${job.userEmail}` : ''}
                  </Text>
                </View>
                <StatusBadge status={job.status} />
              </Pressable>
            ))}
          </View>
        )}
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

function getErrorMessage(error: unknown): string {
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
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  eyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h1,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 22,
  },
  heroStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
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
  heroActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: colors.primaryForeground,
  },
  bulkBar: {
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  bulkText: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  bulkActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  listBlock: {
    gap: spacing.sm,
  },
  jobCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  jobCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.cardAlt,
  },
  jobHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  jobTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
    flex: 1,
  },
  jobMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: 4,
  },
});
