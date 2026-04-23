import type {
  BillingOverview,
  JobSummary,
  ListAnnouncementsResponse,
  ListJobsResponse,
  ListMessagesResponse,
  ListWorkflowTemplatesResponse,
  WorkflowTemplateSummary,
} from '@comfyremote/shared';
import { JOB_STATUSES, ROLES, TERMINAL_JOB_STATUSES } from '@comfyremote/shared';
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
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import type { TabsScreenProps } from '../navigation';
import { apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { colors, radius, spacing, typography } from '../theme';

type WorkflowFilter = 'all' | 'favorite' | 'shared';

export function WorkflowListScreen({ navigation }: TabsScreenProps<'Workflows'>) {
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [filter, setFilter] = React.useState<WorkflowFilter>('all');

  const workflowsQuery = useQuery({
    queryKey: ['workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 50 },
      }),
  });

  const jobsQuery = useQuery({
    queryKey: ['jobs', 'home'],
    queryFn: () =>
      apiFetch<ListJobsResponse>('/jobs', {
        query: { limit: 12 },
      }),
    refetchInterval: 8_000,
  });

  const favoriteQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => apiFetch<{ favoriteIds: string[] }>('/workflows/favorites'),
  });

  const billingQuery = useQuery({
    queryKey: ['billing', 'mobile', 'home'],
    queryFn: () => apiFetch<BillingOverview>('/billing/me'),
  });

  const messagesQuery = useQuery({
    queryKey: ['messages', 'mobile', 'home'],
    queryFn: () =>
      apiFetch<ListMessagesResponse>('/messages', {
        query: { limit: 10 },
      }),
    refetchInterval: 20_000,
  });

  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'mobile', 'home'],
    queryFn: () =>
      apiFetch<ListAnnouncementsResponse>('/announcements/active', {
        query: {
          limit: 10,
          platform: 'ANDROID',
        },
      }),
    refetchInterval: 30_000,
  });

  const favoriteIds = React.useMemo(
    () => new Set(favoriteQuery.data?.favoriteIds ?? []),
    [favoriteQuery.data],
  );

  const toggleFavorite = useMutation({
    mutationFn: async (id: string) => {
      const isFavorite = favoriteIds.has(id);
      await apiFetch(`/workflows/${id}/favorite`, {
        method: isFavorite ? 'DELETE' : 'POST',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorites'] });
    },
  });

  const workflows = workflowsQuery.data?.items ?? [];
  const jobs = jobsQuery.data?.items ?? [];
  const isAdmin = me?.role === ROLES.ADMIN;
  const billingStatus = billingQuery.data?.status;
  const unreadCount = messagesQuery.data?.unreadCount ?? 0;
  const activeAnnouncements = announcementsQuery.data?.items.length ?? 0;
  const isPaidActive = billingStatus?.isPaidActive ?? false;
  const canSubmitCustomNodes =
    billingStatus?.canSubmitCustomNodes ?? me?.capabilities.canSubmitCustomNodes ?? false;
  const currentPlan =
    billingStatus?.currentPlanTier ?? me?.planTier ?? 'FREE';

  const workflowMap = React.useMemo(
    () => new Map(workflows.map((item) => [item.id, item])),
    [workflows],
  );

  const activeJobs = React.useMemo(
    () =>
      jobs.filter(
        (job) =>
          job.status === JOB_STATUSES.QUEUED ||
          job.status === JOB_STATUSES.RUNNING,
      ),
    [jobs],
  );

  const continueJob = React.useMemo(
    () =>
      jobs.find(
        (job) =>
          TERMINAL_JOB_STATUSES.includes(job.status) &&
          job.status !== JOB_STATUSES.CANCELLED &&
          workflowMap.has(job.workflowTemplateId),
      ) ?? null,
    [jobs, workflowMap],
  );

  const filteredWorkflows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return workflows
      .filter((workflow) => {
        if (filter === 'favorite' && !favoriteIds.has(workflow.id)) return false;
        if (filter === 'shared' && !workflow.isShared) return false;
        if (!q) return true;
        return (
          workflow.name.toLowerCase().includes(q) ||
          (workflow.description ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aScore = workflowUsageScore(a, jobs, favoriteIds);
        const bScore = workflowUsageScore(b, jobs, favoriteIds);
        if (aScore !== bScore) return bScore - aScore;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [favoriteIds, filter, jobs, search, workflows]);

  function refreshAll() {
    haptics.selection();
    workflowsQuery.refetch();
    favoriteQuery.refetch();
    jobsQuery.refetch();
    billingQuery.refetch();
    messagesQuery.refetch();
    announcementsQuery.refetch();
  }

  function openWorkflow(workflowId: string, fromJobId?: string) {
    navigation.navigate('WorkflowDetail', { workflowId, fromJobId });
  }

  if (workflowsQuery.isError && workflows.length === 0) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <EmptyState
          icon="!"
          title="暂时无法连接工作台"
          description={
            workflowsQuery.error instanceof Error
              ? workflowsQuery.error.message
              : '请检查 API 服务与网络连接后再重试。'
          }
          actionLabel="重新加载"
          onAction={refreshAll}
          style={styles.emptyList}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              (workflowsQuery.isFetching && workflows.length > 0) ||
              (jobsQuery.isFetching && jobs.length > 0)
            }
            onRefresh={refreshAll}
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
          <Text style={styles.eyebrow}>ComfyRemote</Text>
          <Text style={styles.heroTitle}>移动优先的 ComfyUI 远程控制台</Text>
          <Text style={styles.heroDesc}>
            常用工作流、最近任务、消息提醒和资格提示都集中在这一屏，打开手机就能继续生成。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat label="工作流" value={String(workflows.length)} />
            <HeroStat label="运行中" value={String(activeJobs.length)} />
            <HeroStat label="未读消息" value={String(unreadCount)} />
          </View>
          <View style={styles.heroActions}>
            <QuickAction
              icon="add"
              label="导入工作流"
              onPress={() => navigation.navigate('UploadWorkflow')}
            />
            <QuickAction
              icon="play"
              label="任务中心"
              onPress={() => navigation.navigate('Jobs')}
            />
            <QuickAction
              icon="images"
              label="结果图库"
              onPress={() => navigation.navigate('Gallery')}
            />
            <QuickAction
              icon="mail"
              label="消息中心"
              onPress={() => navigation.navigate('MessageCenter')}
            />
            <QuickAction
              icon="card"
              label="套餐状态"
              onPress={() => navigation.navigate('Billing')}
            />
            {isAdmin ? (
              <QuickAction
                icon="shield-checkmark"
                label="管理后台"
                onPress={() => navigation.navigate('Admin')}
              />
            ) : (
              <QuickAction
                icon="log-out-outline"
                label="退出登录"
                onPress={clear}
              />
            )}
          </View>
        </LinearGradient>

        <View style={styles.noticeCard}>
          <View style={styles.noticeHead}>
            <View style={styles.noticeTitleWrap}>
              <Ionicons
                name={
                  isPaidActive ? 'checkmark-circle-outline' : 'lock-closed-outline'
                }
                size={18}
                color={isPaidActive ? colors.success : colors.warning}
              />
              <Text style={styles.noticeTitle}>
                {isPaidActive ? '付费内测资格已生效' : '当前为免费用户'}
              </Text>
            </View>
            <MiniBadge
              label={currentPlan === 'PRO_INTERNAL' ? '付费内测' : '免费'}
              tone={currentPlan === 'PRO_INTERNAL' ? 'primary' : 'muted'}
            />
          </View>
          <Text style={styles.noticeText}>
            {canSubmitCustomNodes
              ? '你可以在 Web 端提交自定义节点申请。节点通过管理员审核后才会进入可用状态。'
              : '你当前不能提交自定义节点申请，但仍可继续使用平台内置与已审核节点能力。'}
          </Text>
          <Text style={styles.noticeMeta}>
            当前有 {activeAnnouncements} 条生效公告。资格发放、审核结果和维护通知都会进入消息中心。
          </Text>
          <View style={styles.noticeActions}>
            <Pressable
              onPress={() => navigation.navigate('MessageCenter')}
              style={({ pressed }) => [styles.noticeButton, pressed && styles.pressed]}
            >
              <Text style={styles.noticeButtonText}>查看消息</Text>
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('Billing')}
              style={({ pressed }) => [
                styles.noticeButton,
                styles.noticeButtonAlt,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.noticeButtonText}>查看资格</Text>
            </Pressable>
          </View>
        </View>

        {continueJob ? (
          <Section
            title="继续生成"
            actionLabel="查看任务"
            onAction={() => navigation.navigate('JobDetail', { jobId: continueJob.id })}
          >
            <Pressable
              onPress={() =>
                openWorkflow(continueJob.workflowTemplateId, continueJob.id)
              }
              style={styles.continueCard}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>
                  {workflowMap.get(continueJob.workflowTemplateId)?.name ??
                    '未命名工作流'}
                </Text>
                <Text style={styles.cardDesc}>
                  上次运行于 {formatRelativeTime(continueJob.createdAt)}，点开后会自动带入最近一次参数。
                </Text>
              </View>
              <Ionicons
                name="arrow-forward"
                size={18}
                color={colors.primaryForeground}
              />
            </Pressable>
          </Section>
        ) : null}

        <Section
          title="最近任务"
          actionLabel="全部任务"
          onAction={() => navigation.navigate('Jobs')}
        >
          {jobs.length === 0 ? (
            <EmptyState
              icon="+"
              title="还没有运行记录"
              description="先导入一个 ComfyUI 工作流，就可以在手机端直接提交任务。"
              actionLabel="导入工作流"
              onAction={() => navigation.navigate('UploadWorkflow')}
            />
          ) : (
            <View style={styles.listBlock}>
              {jobs.slice(0, 4).map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  workflowName={
                    workflowMap.get(job.workflowTemplateId)?.name ?? '未命名工作流'
                  }
                  onPress={() => navigation.navigate('JobDetail', { jobId: job.id })}
                />
              ))}
            </View>
          )}
        </Section>

        <Section title="工作流库">
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={18} color={colors.muted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="搜索工作流名称或说明"
              placeholderTextColor={colors.muted}
              style={styles.searchInput}
            />
          </View>
          <View style={styles.filterRow}>
            <FilterChip label="全部" active={filter === 'all'} onPress={() => setFilter('all')} />
            <FilterChip
              label="收藏"
              active={filter === 'favorite'}
              onPress={() => setFilter('favorite')}
            />
            <FilterChip
              label="共享"
              active={filter === 'shared'}
              onPress={() => setFilter('shared')}
            />
          </View>

          {filteredWorkflows.length === 0 ? (
            <EmptyState
              icon={search.trim() ? "?" : "+"}
              title={search.trim() ? '没有匹配的工作流' : '还没有工作流'}
              description={
                search.trim()
                  ? '换个关键词，或者清空筛选后再试一次。'
                  : '先导入 ComfyUI API Format 工作流，才能在手机端生成图像。'
              }
              actionLabel={search.trim() ? '清空筛选' : '导入工作流'}
              onAction={() => {
                if (search.trim()) {
                  setSearch('');
                  setFilter('all');
                  return;
                }
                navigation.navigate('UploadWorkflow');
              }}
            />
          ) : (
            <View style={styles.listBlock}>
              {filteredWorkflows.map((workflow) => (
                <WorkflowCard
                  key={workflow.id}
                  workflow={workflow}
                  favorite={favoriteIds.has(workflow.id)}
                  onFavorite={() => toggleFavorite.mutate(workflow.id)}
                  onPress={() => openWorkflow(workflow.id)}
                />
              ))}
            </View>
          )}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({
  title,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction}>
            <Text style={styles.sectionAction}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.quickAction, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={16} color={colors.primaryForeground} />
      <Text style={styles.quickActionText}>{label}</Text>
    </Pressable>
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

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.filterChip, active && styles.filterChipActive]}
    >
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

function WorkflowCard({
  workflow,
  favorite,
  onFavorite,
  onPress,
}: {
  workflow: WorkflowTemplateSummary;
  favorite: boolean;
  onFavorite: () => void;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.workflowCard, pressed && styles.pressed]}
    >
      <View style={{ flex: 1 }}>
        <View style={styles.workflowTitleRow}>
          <Text style={styles.cardTitle}>{workflow.name}</Text>
          <View style={styles.workflowBadges}>
            {workflow.isShared ? (
              <MiniBadge label="共享" />
            ) : (
              <MiniBadge label="私有" tone="muted" />
            )}
            <MiniBadge label={`v${workflow.version}`} tone="muted" />
          </View>
        </View>
        <Text style={styles.cardDesc}>
          {workflow.description ?? '暂无说明，点开后可查看参数与运行入口。'}
        </Text>
        <Text style={styles.cardMeta}>
          成功率 {Math.round(workflow.usage.successRate * 100)}% · 总任务{' '}
          {workflow.usage.totalJobs} · 更新于 {formatRelativeTime(workflow.updatedAt)}
        </Text>
      </View>
      <Pressable onPress={onFavorite} hitSlop={8} style={styles.favoriteButton}>
        <Ionicons
          name={favorite ? 'star' : 'star-outline'}
          size={18}
          color={favorite ? colors.warning : colors.muted}
        />
      </Pressable>
    </Pressable>
  );
}

function JobCard({
  job,
  workflowName,
  onPress,
}: {
  job: JobSummary;
  workflowName: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.jobCard, pressed && styles.pressed]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{workflowName}</Text>
        <Text style={styles.cardDesc}>
          任务 ID：{job.id.slice(0, 10)} · {formatRelativeTime(job.createdAt)}
        </Text>
      </View>
      <StatusBadge status={job.status} />
    </Pressable>
  );
}

function MiniBadge({
  label,
  tone = 'primary',
}: {
  label: string;
  tone?: 'primary' | 'muted';
}) {
  return (
    <View style={[styles.miniBadge, tone === 'muted' && styles.miniBadgeMuted]}>
      <Text
        style={[
          styles.miniBadgeText,
          tone === 'muted' && styles.miniBadgeTextMuted,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function workflowUsageScore(
  workflow: WorkflowTemplateSummary,
  jobs: JobSummary[],
  favoriteIds: Set<string>,
) {
  const recentCount = jobs.filter((job) => job.workflowTemplateId === workflow.id).length;
  return recentCount * 10 + (favoriteIds.has(workflow.id) ? 50 : 0) + workflow.usage.totalJobs;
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
  emptyList: {
    flex: 1,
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
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  quickAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.full,
    backgroundColor: 'rgba(8, 17, 31, 0.35)',
  },
  quickActionText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  noticeCard: {
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  noticeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  noticeTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  noticeTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  noticeText: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  noticeMeta: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  noticeActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  noticeButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  noticeButtonAlt: {
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  noticeButtonText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  sectionAction: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '700',
  },
  continueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  searchInput: {
    flex: 1,
    color: colors.foreground,
    fontSize: 14,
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
  listBlock: {
    gap: spacing.sm,
  },
  workflowCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  workflowTitleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  workflowBadges: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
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
  cardTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  cardDesc: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
    marginTop: 2,
  },
  cardMeta: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 6,
  },
  miniBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: 'rgba(91, 124, 255, 0.16)',
  },
  miniBadgeMuted: {
    backgroundColor: colors.cardAlt,
  },
  miniBadgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  miniBadgeTextMuted: {
    color: colors.mutedStrong,
  },
  favoriteButton: {
    alignSelf: 'flex-start',
    padding: 2,
  },
  pressed: {
    opacity: 0.82,
  },
});
