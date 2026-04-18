import type {
  BulkJobActionDto,
  BulkJobActionResult,
  JobStatus,
  JobSummary,
  ListJobsResponse,
} from '@comfyremote/shared';
import { JOB_STATUSES, TERMINAL_JOB_STATUSES } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';
import type { TabsScreenProps } from '../navigation';

function isTerminal(status: JobStatus): boolean {
  return TERMINAL_JOB_STATUSES.includes(status);
}

function isActive(status: JobStatus): boolean {
  return status === JOB_STATUSES.QUEUED || status === JOB_STATUSES.RUNNING;
}

type FilterKey = 'ALL' | 'ACTIVE' | JobStatus;

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: 'ACTIVE', label: '活跃' },
  { key: JOB_STATUSES.SUCCEEDED, label: '成功' },
  { key: JOB_STATUSES.FAILED, label: '失败' },
  { key: JOB_STATUSES.CANCELLED, label: '已取消' },
];

function matches(job: JobSummary, f: FilterKey): boolean {
  if (f === 'ALL') return true;
  if (f === 'ACTIVE')
    return (
      job.status === JOB_STATUSES.QUEUED || job.status === JOB_STATUSES.RUNNING
    );
  return job.status === f;
}

/**
 * Paginated list of the current user's jobs with status-filter pills.
 * Polls every 5 s so in-flight jobs update without needing a WS
 * subscription for every list row.
 *
 * Supports multi-select: long-press a card to enter selection mode,
 * then tap cards to toggle. A floating action bar offers bulk cancel
 * (for active jobs) and bulk delete (for terminal jobs). A separate
 * "clear queue" button in the header cancels every active job in one
 * call — the shortcut the user asked for.
 */
export function JobListScreen({ navigation }: TabsScreenProps<'Jobs'>) {
  const [filter, setFilter] = React.useState<FilterKey>('ALL');
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const selectionMode = selected.size > 0;

  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['jobs'],
    // Pause polling while the user is in selection mode so rows don't
    // shuffle underneath them mid-tap.
    refetchInterval: selectionMode ? false : 5_000,
    queryFn: () =>
      apiFetch<ListJobsResponse>('/jobs', { query: { limit: 50 } }),
  });

  const items = query.data?.items ?? [];
  const counts = React.useMemo<Record<FilterKey, number>>(() => {
    const c: Record<FilterKey, number> = {
      ALL: items.length,
      ACTIVE: 0,
      QUEUED: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    for (const j of items) {
      c[j.status] += 1;
      if (j.status === 'QUEUED' || j.status === 'RUNNING') c.ACTIVE += 1;
    }
    return c;
  }, [items]);

  const visible = items.filter((j) => matches(j, filter));
  const showSkeleton = query.isPending && items.length === 0;
  const showError = query.isError && items.length === 0;

  // Bulk-action partitioning of the current selection. We keep the
  // full job objects (not just ids) so the action-bar buttons can
  // enable/disable based on what's actually selected.
  const selectedJobs = React.useMemo(
    () => items.filter((j) => selected.has(j.id)),
    [items, selected],
  );
  const selectedActiveIds = selectedJobs.filter((j) => isActive(j.status)).map((j) => j.id);
  const selectedTerminalIds = selectedJobs.filter((j) => isTerminal(j.status)).map((j) => j.id);
  const activeTotal = counts.ACTIVE;

  function exitSelection() {
    setSelected(new Set());
  }

  function toggleSelected(id: string) {
    haptics.selection();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function beginSelection(id: string) {
    haptics.medium();
    setSelected((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    haptics.selection();
    setSelected(new Set(visible.map((j) => j.id)));
  }

  // ---------- mutations ----------

  function reportBulkResult(verb: string, result: BulkJobActionResult) {
    const ok = result.succeeded.length;
    const skipped = result.skipped.length;
    if (ok > 0 && skipped === 0) {
      toast.success(`已${verb} ${ok} 个任务`);
    } else if (ok > 0 && skipped > 0) {
      toast.info(`${verb} ${ok} 个，跳过 ${skipped} 个`, result.skipped[0]?.reason);
    } else if (ok === 0 && skipped > 0) {
      toast.error(`全部跳过（${skipped}）`, result.skipped[0]?.reason);
    }
  }

  const bulkCancel = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<BulkJobActionResult>('/jobs/bulk/cancel', {
        method: 'POST',
        body: { ids } satisfies BulkJobActionDto,
      }),
    onSuccess: (result) => {
      reportBulkResult('取消', result);
      exitSelection();
      qc.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => toast.error('批量取消失败', err instanceof Error ? err.message : undefined),
  });

  const bulkDelete = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<BulkJobActionResult>('/jobs/bulk/delete', {
        method: 'POST',
        body: { ids } satisfies BulkJobActionDto,
      }),
    onSuccess: (result) => {
      reportBulkResult('删除', result);
      exitSelection();
      qc.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => toast.error('批量删除失败', err instanceof Error ? err.message : undefined),
  });

  const clearQueue = useMutation({
    mutationFn: () =>
      apiFetch<BulkJobActionResult>('/jobs/queue/clear', { method: 'POST' }),
    onSuccess: (result) => {
      if (result.succeeded.length === 0 && result.skipped.length === 0) {
        toast.info('队列已经是空的');
      } else {
        reportBulkResult('清空', result);
      }
      qc.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => toast.error('清空队列失败', err instanceof Error ? err.message : undefined),
  });

  function confirmBulkCancel() {
    if (selectedActiveIds.length === 0) return;
    Alert.alert(
      '取消任务',
      `确认取消选中的 ${selectedActiveIds.length} 个活跃任务？`,
      [
        { text: '再想想', style: 'cancel' },
        {
          text: '确认取消',
          style: 'destructive',
          onPress: () => bulkCancel.mutate(selectedActiveIds),
        },
      ],
    );
  }

  function confirmBulkDelete() {
    if (selectedTerminalIds.length === 0) return;
    Alert.alert(
      '删除任务',
      `确认永久删除选中的 ${selectedTerminalIds.length} 个已完成/已失败/已取消任务？删除后无法恢复。`,
      [
        { text: '再想想', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => bulkDelete.mutate(selectedTerminalIds),
        },
      ],
    );
  }

  function confirmClearQueue() {
    if (activeTotal === 0) {
      toast.info('当前没有活跃任务');
      return;
    }
    Alert.alert(
      '清空队列',
      `这将取消当前 ${activeTotal} 个活跃任务（排队中 + 运行中）。已经在跑的任务也会尝试中断。`,
      [
        { text: '再想想', style: 'cancel' },
        {
          text: '清空',
          style: 'destructive',
          onPress: () => clearQueue.mutate(),
        },
      ],
    );
  }

  // Horizontal auto-scroll: when a pill is tapped, spring the scrollview
  // so the selected pill is roughly centred. We track each pill's layout
  // width + offset as it mounts so the spring knows where to land.
  const pillScrollRef = React.useRef<ScrollView>(null);
  const pillLayouts = React.useRef<Record<FilterKey, { x: number; w: number }>>(
    {
      ALL: { x: 0, w: 0 },
      ACTIVE: { x: 0, w: 0 },
      QUEUED: { x: 0, w: 0 },
      RUNNING: { x: 0, w: 0 },
      SUCCEEDED: { x: 0, w: 0 },
      FAILED: { x: 0, w: 0 },
      CANCELLED: { x: 0, w: 0 },
    },
  );

  function selectFilter(key: FilterKey) {
    haptics.selection();
    setFilter(key);
    const layout = pillLayouts.current[key];
    if (layout && layout.w > 0 && pillScrollRef.current) {
      // Centre-align the pill. Use the actual window width so the
      // follow motion feels right on every device.
      const viewport = Dimensions.get('window').width;
      const target = Math.max(0, layout.x + layout.w / 2 - viewport / 2);
      pillScrollRef.current.scrollTo({ x: target, animated: true });
    }
  }

  const bulkBusy = bulkCancel.isPending || bulkDelete.isPending;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        {selectionMode ? (
          <>
            <Pressable
              onPress={() => {
                haptics.selection();
                exitSelection();
              }}
              hitSlop={8}
              style={styles.headerIconBtn}
            >
              <Ionicons name="close" size={22} color={colors.foreground} />
            </Pressable>
            <Text style={styles.titleCompact}>已选 {selected.size}</Text>
            <Pressable onPress={selectAllVisible} hitSlop={8} style={styles.headerTextBtn}>
              <Text style={styles.headerActionText}>
                {selected.size === visible.length && visible.length > 0
                  ? '已全选'
                  : '全选'}
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={styles.title}>任务</Text>
            <Pressable
              onPress={confirmClearQueue}
              hitSlop={10}
              disabled={activeTotal === 0 || clearQueue.isPending}
              style={[
                styles.clearQueueBtn,
                (activeTotal === 0 || clearQueue.isPending) && styles.clearQueueBtnDisabled,
              ]}
            >
              <Ionicons
                name="trash-bin-outline"
                size={14}
                color={activeTotal === 0 ? colors.muted : colors.foreground}
              />
              <Text
                style={[
                  styles.clearQueueText,
                  activeTotal === 0 && styles.clearQueueTextDisabled,
                ]}
              >
                清空队列{activeTotal > 0 ? ` (${activeTotal})` : ''}
              </Text>
            </Pressable>
          </>
        )}
      </View>

      <ScrollView
        ref={pillScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}
      >
        {FILTERS.map((f) => (
          <FilterPill
            key={f.key}
            label={f.label}
            count={counts[f.key]}
            active={f.key === filter}
            onPress={() => selectFilter(f.key)}
            onLayout={(x, w) => {
              pillLayouts.current[f.key] = { x, w };
            }}
          />
        ))}
      </ScrollView>

      {showSkeleton ? (
        <View style={styles.list}>
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} delay={i * 50} style={styles.skeletonCard}>
              <View style={styles.skeletonRow}>
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Skeleton height={14} width="55%" />
                  <Skeleton height={10} width="40%" />
                </View>
                <Skeleton height={20} width={76} borderRadius={12} />
              </View>
            </Card>
          ))}
        </View>
      ) : showError ? (
        <EmptyState
          icon="📡"
          title="连不上服务器"
          description={
            query.error instanceof Error ? query.error.message : '请检查 API 是否启动，以及设备与后端在同一网络。'
          }
          actionLabel="重试"
          onAction={() => query.refetch()}
          style={styles.emptyList}
        />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          contentContainerStyle={
            visible.length === 0 ? styles.emptyList : styles.list
          }
          ItemSeparatorComponent={() => (
            <View style={{ height: spacing.sm }} />
          )}
          refreshControl={
            <RefreshControl
              refreshing={query.isFetching && items.length > 0}
              onRefresh={() => {
                haptics.selection();
                query.refetch();
              }}
              tintColor={colors.muted}
              colors={[colors.primary]}
              progressBackgroundColor={colors.card}
            />
          }
          renderItem={({ item, index }) => (
            <JobRow
              job={item}
              index={index}
              selected={selected.has(item.id)}
              selectionMode={selectionMode}
              onPress={() => {
                if (selectionMode) {
                  toggleSelected(item.id);
                } else {
                  haptics.selection();
                  navigation.navigate('JobDetail', { jobId: item.id });
                }
              }}
              onLongPress={() => beginSelection(item.id)}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon={filter === 'ALL' ? '📭' : '🔍'}
              title={
                filter === 'ALL' ? '还没有任务' : '没有符合筛选的任务'
              }
              description={
                filter === 'ALL'
                  ? '从"工作流"里挑一个流程，提交后就会出现在这里。'
                  : '切换上面的筛选条件看看其他状态的任务。'
              }
              actionLabel={filter === 'ALL' ? undefined : '查看全部'}
              onAction={filter === 'ALL' ? undefined : () => selectFilter('ALL')}
            />
          }
          // Leave room for the floating action bar so the last card
          // isn't covered when the user has selections active.
          ListFooterComponent={
            selectionMode ? <View style={{ height: 96 }} /> : null
          }
        />
      )}

      {selectionMode && (
        <BulkActionBar
          bottomInset={insets.bottom}
          busy={bulkBusy}
          totalSelected={selected.size}
          activeCount={selectedActiveIds.length}
          terminalCount={selectedTerminalIds.length}
          onCancel={confirmBulkCancel}
          onDelete={confirmBulkDelete}
        />
      )}
    </SafeAreaView>
  );
}

/**
 * One row in the jobs list. Mostly presentational — it's extracted
 * here so the parent can stay focused on selection/bulk wiring. When
 * selection mode is on, we fade in a checkbox on the left and tint
 * the card; otherwise it behaves exactly like before (tap → detail).
 */
function JobRow({
  job,
  index,
  selected,
  selectionMode,
  onPress,
  onLongPress,
}: {
  job: JobSummary;
  index: number;
  selected: boolean;
  selectionMode: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={280}>
      <Card
        delay={Math.min(index * 40, 240)}
        style={selected ? styles.cardSelected : undefined}
      >
        <View style={styles.row}>
          {selectionMode && (
            <Animated.View
              entering={FadeInDown.duration(180)}
              exiting={FadeOutDown.duration(140)}
              style={[styles.checkbox, selected && styles.checkboxActive]}
            >
              {selected ? (
                <Ionicons
                  name="checkmark"
                  size={14}
                  color={colors.primaryForeground}
                />
              ) : null}
            </Animated.View>
          )}
          <View style={styles.rowMain}>
            <Text style={styles.id} numberOfLines={1}>
              {job.id.slice(0, 12)}…
            </Text>
            <Text style={styles.meta}>
              v{job.workflowVersion} · {formatRelativeTime(job.createdAt)}
            </Text>
            {job.status === 'RUNNING' && (
              <Text style={styles.meta}>
                进度 {Math.round(job.progress * 100)}%
              </Text>
            )}
            {job.error ? (
              <Text style={styles.errText} numberOfLines={1}>
                {job.error}
              </Text>
            ) : null}
          </View>
          <StatusBadge status={job.status} />
        </View>
      </Card>
    </Pressable>
  );
}

/**
 * Floating action bar that slides up from the bottom while selection
 * mode is active. The "取消 N" button is disabled when no active jobs
 * are selected (nothing to cancel); the "删除 N" button is disabled
 * when no terminal jobs are selected. That way the UI tells the user
 * what subset of their selection each action applies to without a
 * separate explanation.
 */
function BulkActionBar({
  bottomInset,
  busy,
  totalSelected,
  activeCount,
  terminalCount,
  onCancel,
  onDelete,
}: {
  bottomInset: number;
  busy: boolean;
  totalSelected: number;
  activeCount: number;
  terminalCount: number;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <Animated.View
      entering={FadeInDown.springify().damping(18).stiffness(220)}
      exiting={FadeOutDown.duration(160)}
      style={[
        styles.actionBar,
        { paddingBottom: Math.max(bottomInset, spacing.sm) + spacing.xs },
      ]}
    >
      <View style={styles.actionBarInner}>
        <BulkActionButton
          icon="stop-circle-outline"
          label={`取消 ${activeCount || ''}`.trim()}
          disabled={activeCount === 0 || busy}
          onPress={onCancel}
          tone="warning"
        />
        <BulkActionButton
          icon="trash-outline"
          label={`删除 ${terminalCount || ''}`.trim()}
          disabled={terminalCount === 0 || busy}
          onPress={onDelete}
          tone="destructive"
        />
      </View>
      <Text style={styles.actionBarHint}>
        选中 {totalSelected} · 活跃 {activeCount} · 已终止 {terminalCount}
      </Text>
    </Animated.View>
  );
}

function BulkActionButton({
  icon,
  label,
  disabled,
  onPress,
  tone,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  disabled: boolean;
  onPress: () => void;
  tone: 'warning' | 'destructive';
}) {
  const color = disabled
    ? colors.muted
    : tone === 'destructive'
      ? colors.destructive
      : colors.warning;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionBtn,
        pressed && !disabled && styles.actionBtnPressed,
        disabled && styles.actionBtnDisabled,
      ]}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.actionBtnLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Filter pill with a spring-scale press animation and a layout callback
 * we use in the parent to auto-centre the selected pill in the scroll
 * view. The active colour transition is also animated for a softer feel.
 */
function FilterPill({
  label,
  count,
  active,
  onPress,
  onLayout,
}: {
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
  onLayout: (x: number, w: number) => void;
}) {
  const press = useSharedValue(1);
  const activeAmt = useSharedValue(active ? 1 : 0);

  React.useEffect(() => {
    activeAmt.value = withTiming(active ? 1 : 0, { duration: 220 });
  }, [active, activeAmt]);

  const animatedContainer = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
  }));

  return (
    <Animated.View
      layout={LinearTransition.springify().damping(20).stiffness(240)}
      style={animatedContainer}
      onLayout={(e) =>
        onLayout(e.nativeEvent.layout.x, e.nativeEvent.layout.width)
      }
    >
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          press.value = withSpring(0.94, { damping: 14, stiffness: 260 });
        }}
        onPressOut={() => {
          press.value = withSpring(1, { damping: 12, stiffness: 220 });
        }}
        style={[styles.pill, active && styles.pillActive]}
      >
        <Text style={[styles.pillText, active && styles.pillTextActive]}>
          {label}
        </Text>
        <View style={[styles.pillBadge, active && styles.pillBadgeActive]}>
          <Text
            style={[
              styles.pillBadgeText,
              active && styles.pillBadgeTextActive,
            ]}
          >
            {count}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  title: {
    ...typography.h1,
    color: colors.foreground,
    flex: 1,
  },
  titleCompact: {
    ...typography.h2,
    color: colors.foreground,
    flex: 1,
    textAlign: 'center',
  },
  headerIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
  },
  headerTextBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  headerActionText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '600',
  },
  clearQueueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  clearQueueBtnDisabled: {
    opacity: 0.55,
  },
  clearQueueText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '600',
  },
  clearQueueTextDisabled: {
    color: colors.muted,
  },
  cardSelected: {
    borderColor: colors.primary,
    borderWidth: 1,
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  checkboxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.xs,
  },
  actionBarInner: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    gap: spacing.md,
  },
  actionBarHint: {
    ...typography.small,
    color: colors.muted,
    textAlign: 'center',
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  actionBtnPressed: {
    opacity: 0.7,
  },
  actionBtnDisabled: {
    opacity: 0.45,
  },
  actionBtnLabel: {
    ...typography.body,
    fontWeight: '600',
  },
  pillRow: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    gap: 6,
    marginRight: spacing.xs,
  },
  pillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  pillText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  pillTextActive: {
    color: colors.primaryForeground,
  },
  pillBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
  },
  pillBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
  },
  pillBadgeTextActive: {
    color: colors.primaryForeground,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  skeletonCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  row: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  id: {
    ...typography.body,
    color: colors.foreground,
    fontFamily: 'Courier',
    fontWeight: '600',
  },
  meta: {
    ...typography.small,
    color: colors.muted,
  },
  errText: {
    ...typography.small,
    color: colors.destructive,
  },
  empty: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
});
