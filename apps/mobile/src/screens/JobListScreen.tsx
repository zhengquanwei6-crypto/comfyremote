import type { JobStatus, JobSummary, ListJobsResponse } from '@comfyremote/shared';
import { JOB_STATUSES } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import {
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
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing, typography } from '../theme';
import type { TabsScreenProps } from '../navigation';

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
 */
export function JobListScreen({ navigation }: TabsScreenProps<'Jobs'>) {
  const [filter, setFilter] = React.useState<FilterKey>('ALL');

  const query = useQuery({
    queryKey: ['jobs'],
    queryFn: () =>
      apiFetch<ListJobsResponse>('/jobs', { query: { limit: 50 } }),
    refetchInterval: 5_000,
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

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>任务</Text>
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
            <Pressable
              onPress={() => {
                haptics.selection();
                navigation.navigate('JobDetail', { jobId: item.id });
              }}
            >
              <Card delay={Math.min(index * 40, 240)}>
                <View style={styles.row}>
                  <View style={styles.rowMain}>
                    <Text style={styles.id} numberOfLines={1}>
                      {item.id.slice(0, 12)}…
                    </Text>
                    <Text style={styles.meta}>
                      v{item.workflowVersion} ·{' '}
                      {formatRelativeTime(item.createdAt)}
                    </Text>
                    {item.status === 'RUNNING' && (
                      <Text style={styles.meta}>
                        进度 {Math.round(item.progress * 100)}%
                      </Text>
                    )}
                    {item.error ? (
                      <Text style={styles.errText} numberOfLines={1}>
                        {item.error}
                      </Text>
                    ) : null}
                  </View>
                  <StatusBadge status={item.status} />
                </View>
              </Card>
            </Pressable>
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
        />
      )}
    </SafeAreaView>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: {
    ...typography.h1,
    color: colors.foreground,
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
