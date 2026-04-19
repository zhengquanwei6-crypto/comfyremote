import type { ListWorkflowTemplatesResponse } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { Skeleton } from '../components/Skeleton';
import { apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { colors, radius, spacing, typography } from '../theme';
import type { TabsScreenProps } from '../navigation';

export function WorkflowListScreen({ navigation }: TabsScreenProps<'Workflows'>) {
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);

  const query = useQuery({
    queryKey: ['workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', { query: { limit: 50 } }),
  });

  const items = query.data?.items ?? [];
  const showSkeleton = query.isPending && items.length === 0;
  const showError = query.isError && items.length === 0;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>工作流</Text>
          {me && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {me.email}
            </Text>
          )}
        </View>
        <Pressable
          onPress={() => {
            haptics.light();
            navigation.navigate('UploadWorkflow');
          }}
          hitSlop={8}
          style={({ pressed }) => [
            styles.uploadBtn,
            pressed && styles.uploadBtnPressed,
          ]}
        >
          <Ionicons
            name="cloud-upload-outline"
            size={16}
            color={colors.primary}
          />
          <Text style={styles.uploadBtnText}>上传</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            haptics.selection();
            navigation.navigate('Settings');
          }}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && styles.iconBtnPressed,
          ]}
          accessibilityLabel="设置"
        >
          <Ionicons name="settings-outline" size={20} color={colors.muted} />
        </Pressable>
        <Pressable
          onPress={() => {
            haptics.selection();
            clear();
          }}
          hitSlop={8}
        >
          <Text style={styles.logout}>退出</Text>
        </Pressable>
      </View>

      {showSkeleton ? (
        <View style={styles.list}>
          {[0, 1, 2].map((i) => (
            <WorkflowCardSkeleton key={i} delay={i * 60} />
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
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={
            items.length === 0 ? styles.emptyList : styles.list
          }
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
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() => {
                haptics.selection();
                navigation.navigate('WorkflowDetail', { workflowId: item.id });
              }}
            >
              <Card delay={index * 60}>
                <View style={styles.card}>
                  <View style={styles.cardTitleRow}>
                    <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.isShared ? (
                      <View style={styles.sharedBadge}>
                        <Text style={styles.sharedBadgeText}>已分享</Text>
                      </View>
                    ) : null}
                  </View>
                  {item.description ? (
                    <Text style={styles.desc} numberOfLines={2}>
                      {item.description}
                    </Text>
                  ) : null}
                  <Text style={styles.version}>v{item.version}</Text>
                </View>
              </Card>
            </Pressable>
          )}
          ListEmptyComponent={
            <EmptyState
              icon="🧩"
              title="还没有工作流"
              description="在 Web 端导出 ComfyUI 流程后刷新这里就能看到。"
              actionLabel="刷新"
              onAction={() => query.refetch()}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

/** Scaffolds a single workflow card while the list query is pending. */
function WorkflowCardSkeleton({ delay = 0 }: { delay?: number }) {
  return (
    <Card delay={delay} style={styles.skeletonCard}>
      <View style={styles.skeletonRow}>
        <Skeleton height={18} width="60%" />
        <Skeleton height={12} width="30%" />
      </View>
      <Skeleton height={12} width="90%" style={styles.skeletonLine} />
      <Skeleton height={12} width="70%" style={styles.skeletonLine} />
    </Card>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  title: {
    ...typography.h1,
    color: colors.foreground,
  },
  subtitle: {
    ...typography.small,
    color: colors.muted,
  },
  logout: {
    ...typography.body,
    color: colors.muted,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.primary,
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
  },
  uploadBtnPressed: {
    opacity: 0.7,
  },
  iconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
  },
  iconBtnPressed: {
    opacity: 0.6,
  },
  uploadBtnText: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '600',
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  skeletonCard: {
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  skeletonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  skeletonLine: {
    marginTop: spacing.xs,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sharedBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  sharedBadgeText: {
    ...typography.small,
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
  },
  name: {
    ...typography.h3,
    color: colors.foreground,
  },
  desc: {
    ...typography.small,
    color: colors.muted,
  },
  version: {
    ...typography.small,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  empty: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
});
