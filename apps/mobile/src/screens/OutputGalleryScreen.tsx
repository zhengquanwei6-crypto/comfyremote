import type {
  BulkOutputMutationResult,
  ClearOutputGalleryResult,
  ListOutputGalleryResponse,
  OutputGalleryItem,
  OutputGalleryScope,
} from '@comfyremote/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AssetThumb } from '../components/AssetThumb';
import { EmptyState } from '../components/EmptyState';
import { OutputViewer } from '../components/OutputViewer';
import { apiFetch } from '../lib/api-client';
import { formatRelativeTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import type { TabsScreenProps } from '../navigation';
import { colors, radius, spacing, typography } from '../theme';

type AlbumView = 'main' | 'private' | 'favorites';
type TimeFilter = 'all' | 'today' | 'week';

const FAVORITES_KEY = 'comfyremote:output-favorites:v1';

export function OutputGalleryScreen({ navigation }: TabsScreenProps<'Gallery'>) {
  const queryClient = useQueryClient();
  const [viewerOpen, setViewerOpen] = React.useState(false);
  const [viewerIndex, setViewerIndex] = React.useState(0);
  const [albumView, setAlbumView] = React.useState<AlbumView>('main');
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>('all');
  const [favoriteIds, setFavoriteIds] = React.useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  const query = useQuery({
    queryKey: ['outputs', 'gallery'],
    queryFn: () => apiFetch<ListOutputGalleryResponse>('/assets/outputs/gallery'),
  });

  React.useEffect(() => {
    AsyncStorage.getItem(FAVORITES_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setFavoriteIds(new Set(parsed.filter((id) => typeof id === 'string')));
        }
      })
      .catch(() => undefined);
  }, []);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/assets/outputs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['outputs', 'gallery'] });
      toast.success('图片已删除');
    },
    onError: (err: unknown) => {
      toast.error('删除失败', err instanceof Error ? err.message : '未知错误');
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<BulkOutputMutationResult>('/assets/outputs/bulk-delete', {
        method: 'POST',
        body: { ids },
      }),
    onSuccess: (result) => {
      setSelectedIds(new Set());
      setSelectionMode(false);
      queryClient.invalidateQueries({ queryKey: ['outputs', 'gallery'] });
      toast.success(
        '批量删除完成',
        `成功 ${result.succeeded.length} 张，跳过 ${result.skipped.length} 张`,
      );
    },
    onError: (err: unknown) => {
      toast.error('批量删除失败', err instanceof Error ? err.message : '未知错误');
    },
  });

  const privacyMutation = useMutation({
    mutationFn: ({ id, isPrivate }: { id: string; isPrivate: boolean }) =>
      apiFetch(`/assets/outputs/${id}/privacy`, {
        method: 'PATCH',
        body: { isPrivate },
      }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['outputs', 'gallery'] });
      toast.success(vars.isPrivate ? '已移入私密图库' : '已移回主图库');
    },
  });

  const bulkPrivacyMutation = useMutation({
    mutationFn: ({
      ids,
      isPrivate,
    }: {
      ids: string[];
      isPrivate: boolean;
    }) =>
      apiFetch<BulkOutputMutationResult>('/assets/outputs/bulk-privacy', {
        method: 'POST',
        body: { ids, isPrivate },
      }),
    onSuccess: (result, vars) => {
      setSelectedIds(new Set());
      setSelectionMode(false);
      queryClient.invalidateQueries({ queryKey: ['outputs', 'gallery'] });
      toast.success(
        vars.isPrivate ? '已移入私密图库' : '已移回主图库',
        `成功 ${result.succeeded.length} 张`,
      );
    },
  });

  const clearMutation = useMutation({
    mutationFn: (scope: OutputGalleryScope) =>
      apiFetch<ClearOutputGalleryResult>('/assets/outputs/clear', {
        method: 'DELETE',
        body: { scope },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['outputs', 'gallery'] });
      toast.success('当前相册已清空', `共删除 ${result.deletedCount} 张`);
      setSelectedIds(new Set());
      setSelectionMode(false);
    },
    onError: (err: unknown) => {
      toast.error('清空失败', err instanceof Error ? err.message : '未知错误');
    },
  });

  const rawItems = query.data?.items ?? [];

  const items = React.useMemo(
    () =>
      rawItems.filter((item) => {
        if (albumView === 'main' && item.isPrivate) return false;
        if (albumView === 'private' && !item.isPrivate) return false;
        if (albumView === 'favorites' && !favoriteIds.has(item.id)) return false;
        if (timeFilter === 'today' && !isToday(item.createdAt)) return false;
        if (timeFilter === 'week' && !isWithinDays(item.createdAt, 7)) return false;
        return true;
      }),
    [albumView, favoriteIds, rawItems, timeFilter],
  );

  const viewerAssetIds = React.useMemo(() => items.map((item) => item.id), [items]);

  function toggleFavorite(id: string) {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next))).catch(
        () => undefined,
      );
      return next;
    });
  }

  function toggleSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openViewer(index: number) {
    setViewerIndex(index);
    setViewerOpen(true);
  }

  function confirmSingleDelete(id: string) {
    Alert.alert('删除图片', '删除后将从图库隐藏，并在任务详情中显示为“图片已删除”。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => deleteMutation.mutate(id) },
    ]);
  }

  function confirmClearCurrentAlbum() {
    const scope: OutputGalleryScope =
      albumView === 'private' ? 'private' : albumView === 'main' ? 'main' : 'all';
    Alert.alert('清空当前相册', '这个操作会批量软删除当前相册下的所有图片。', [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: () => clearMutation.mutate(scope) },
    ]);
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        numColumns={2}
        contentContainerStyle={items.length === 0 ? styles.emptyList : styles.list}
        columnWrapperStyle={items.length > 0 ? styles.columns : undefined}
        refreshControl={
          <RefreshControl
            refreshing={query.isFetching && !query.isPending}
            onRefresh={() => query.refetch()}
            tintColor={colors.muted}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <LinearGradient
              colors={['rgba(91, 124, 255, 0.26)', 'rgba(25, 43, 78, 0.94)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.hero}
            >
              <View style={styles.heroHeader}>
                <View>
                  <Text style={styles.eyebrow}>结果管理</Text>
                  <Text style={styles.title}>输出图库</Text>
                  <Text style={styles.subtitle}>
                    统一查看结果、管理私密相册、删除无用输出，并随时回到工作流继续生成。
                  </Text>
                </View>
                <Pressable
                  onPress={() => setSelectionMode((prev) => !prev)}
                  style={styles.manageBtn}
                >
                  <Ionicons
                    name={selectionMode ? 'close-outline' : 'checkbox-outline'}
                    size={18}
                    color={colors.primaryForeground}
                  />
                  <Text style={styles.manageBtnText}>
                    {selectionMode ? '退出管理' : '管理'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.summaryRow}>
                <SummaryStat label="主图库" value={rawItems.filter((item) => !item.isPrivate).length} />
                <SummaryStat label="私密图库" value={rawItems.filter((item) => item.isPrivate).length} />
                <SummaryStat label="收藏" value={favoriteIds.size} />
              </View>

              <View style={styles.filterRow}>
                <FilterChip label="主图库" active={albumView === 'main'} onPress={() => setAlbumView('main')} />
                <FilterChip label="私密图库" active={albumView === 'private'} onPress={() => setAlbumView('private')} />
                <FilterChip label="收藏" active={albumView === 'favorites'} onPress={() => setAlbumView('favorites')} />
              </View>

              <View style={styles.filterRow}>
                <FilterChip label="全部时间" active={timeFilter === 'all'} onPress={() => setTimeFilter('all')} />
                <FilterChip label="今天" active={timeFilter === 'today'} onPress={() => setTimeFilter('today')} />
                <FilterChip label="7 天内" active={timeFilter === 'week'} onPress={() => setTimeFilter('week')} />
              </View>

              {selectionMode ? (
                <View style={styles.selectionBar}>
                  <Text style={styles.selectionText}>已选 {selectedIds.size} 张</Text>
                  <View style={styles.selectionActions}>
                    <MiniAction
                      label="移入私密"
                      onPress={() =>
                        selectedIds.size > 0 &&
                        bulkPrivacyMutation.mutate({
                          ids: Array.from(selectedIds),
                          isPrivate: true,
                        })
                      }
                      disabled={selectedIds.size === 0}
                    />
                    <MiniAction
                      label="移回主图库"
                      onPress={() =>
                        selectedIds.size > 0 &&
                        bulkPrivacyMutation.mutate({
                          ids: Array.from(selectedIds),
                          isPrivate: false,
                        })
                      }
                      disabled={selectedIds.size === 0}
                    />
                    <MiniAction
                      label="批量删除"
                      destructive
                      onPress={() =>
                        selectedIds.size > 0 &&
                        bulkDeleteMutation.mutate(Array.from(selectedIds))
                      }
                      disabled={selectedIds.size === 0}
                    />
                  </View>
                </View>
              ) : (
                <Pressable onPress={confirmClearCurrentAlbum} style={styles.clearBtn}>
                  <Ionicons name="trash-outline" size={16} color={colors.destructive} />
                  <Text style={styles.clearBtnText}>清空当前相册</Text>
                </Pressable>
              )}
            </LinearGradient>
          </View>
        }
        renderItem={({ item, index }) => (
          (() => {
            const job = item.job;
            return (
          <GalleryTile
            item={item}
            selectionMode={selectionMode}
            selected={selectedIds.has(item.id)}
            favorite={favoriteIds.has(item.id)}
            onSelect={() => toggleSelection(item.id)}
            onOpen={() => openViewer(index)}
            onToggleFavorite={() => toggleFavorite(item.id)}
            onTogglePrivacy={() =>
              privacyMutation.mutate({
                id: item.id,
                isPrivate: !item.isPrivate,
              })
            }
            onDelete={() => confirmSingleDelete(item.id)}
            onRegenerate={
              job
                ? () =>
                    navigation.navigate('WorkflowDetail', {
                      workflowId: job.workflowTemplateId,
                      fromJobId: job.id,
                    })
                : undefined
            }
          />
            );
          })()
        )}
        ListEmptyComponent={
          <EmptyState
            icon="images-outline"
            title={query.isError ? '图库加载失败' : '当前相册还没有图片'}
            description={
              query.isError
                ? query.error instanceof Error
                  ? query.error.message
                  : '请稍后重试。'
                : '完成一次生成后，结果会自动同步到这里。'
            }
            actionLabel="刷新"
            onAction={() => query.refetch()}
          />
        }
      />

      <OutputViewer
        open={viewerOpen}
        onClose={() => setViewerOpen(false)}
        assetIds={viewerAssetIds}
        initialIndex={viewerIndex}
      />
    </SafeAreaView>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.summaryStat}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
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
    <Pressable onPress={onPress} style={[styles.filterChip, active && styles.filterChipActive]}>
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

function MiniAction({
  label,
  onPress,
  destructive,
  disabled,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.miniAction,
        destructive && styles.miniActionDanger,
        disabled && styles.miniActionDisabled,
      ]}
    >
      <Text
        style={[
          styles.miniActionText,
          destructive && styles.miniActionTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function GalleryTile({
  item,
  selectionMode,
  selected,
  favorite,
  onSelect,
  onOpen,
  onToggleFavorite,
  onTogglePrivacy,
  onDelete,
  onRegenerate,
}: {
  item: OutputGalleryItem;
  selectionMode: boolean;
  selected: boolean;
  favorite: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onTogglePrivacy: () => void;
  onDelete: () => void;
  onRegenerate?: () => void;
}) {
  return (
    <View style={styles.tile}>
      <Pressable
        onPress={selectionMode ? onSelect : onOpen}
        style={[styles.tilePressable, selected && styles.tileSelected]}
      >
        <AssetThumb assetId={item.id} style={styles.thumb} />
        <View style={styles.tileTopBar}>
          <Pressable onPress={onToggleFavorite} style={styles.circleBtn}>
            <Ionicons
              name={favorite ? 'heart' : 'heart-outline'}
              size={16}
              color={favorite ? colors.destructive : colors.foreground}
            />
          </Pressable>
          {selectionMode ? (
            <View style={[styles.selectionDot, selected && styles.selectionDotActive]} />
          ) : (
            <Pressable onPress={onTogglePrivacy} style={styles.circleBtn}>
              <Ionicons
                name={item.isPrivate ? 'lock-closed-outline' : 'lock-open-outline'}
                size={16}
                color={colors.foreground}
              />
            </Pressable>
          )}
        </View>

        <View style={styles.tileMeta}>
          <Text style={styles.workflowName} numberOfLines={1}>
            {item.job?.workflowName ?? '未命名工作流'}
          </Text>
          <Text style={styles.tileSub} numberOfLines={1}>
            第 {(item.batchIndex ?? item.outputIndex ?? 0) + 1} 张 · {formatRelativeTime(item.createdAt)}
          </Text>
        </View>
      </Pressable>

      {!selectionMode ? (
        <View style={styles.tileActions}>
          {onRegenerate ? (
            <Pressable onPress={onRegenerate} style={styles.tileActionBtn}>
              <Ionicons name="refresh-outline" size={14} color={colors.primary} />
              <Text style={styles.tileActionText}>重跑</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onDelete} style={styles.tileActionBtn}>
            <Ionicons name="trash-outline" size={14} color={colors.destructive} />
            <Text style={[styles.tileActionText, { color: colors.destructive }]}>删除</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function isToday(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return date.toDateString() === now.toDateString();
}

function isWithinDays(value: string, days: number): boolean {
  const date = new Date(value).getTime();
  return Date.now() - date <= days * 24 * 60 * 60 * 1000;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xxl,
  },
  emptyList: {
    flexGrow: 1,
    padding: spacing.lg,
  },
  columns: {
    gap: spacing.sm,
  },
  headerWrap: {
    gap: spacing.sm,
    marginBottom: spacing.md,
    paddingTop: spacing.sm,
  },
  hero: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  heroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  eyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  title: {
    ...typography.h1,
    color: colors.foreground,
  },
  subtitle: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 21,
    marginTop: 4,
  },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: 'rgba(8, 17, 31, 0.32)',
  },
  manageBtnText: {
    ...typography.body,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  summaryStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.32)',
  },
  summaryValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  summaryLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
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
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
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
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  clearBtnText: {
    ...typography.small,
    color: colors.destructive,
    fontWeight: '700',
  },
  selectionBar: {
    gap: spacing.sm,
  },
  selectionText: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  selectionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  miniAction: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  miniActionDanger: {
    borderColor: colors.destructive,
    backgroundColor: colors.destructiveBg,
  },
  miniActionDisabled: {
    opacity: 0.45,
  },
  miniActionText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '700',
  },
  miniActionTextDanger: {
    color: colors.destructive,
  },
  tile: {
    flex: 1,
    gap: spacing.xs,
  },
  tilePressable: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  tileSelected: {
    borderColor: colors.primary,
  },
  thumb: {
    aspectRatio: 1,
  },
  tileTopBar: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    right: spacing.xs,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  circleBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 17, 31, 0.7)',
  },
  selectionDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.foreground,
    backgroundColor: 'rgba(8, 17, 31, 0.65)',
  },
  selectionDotActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  tileMeta: {
    padding: spacing.sm,
    gap: 2,
  },
  workflowName: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  tileSub: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  tileActions: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  tileActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tileActionText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '700',
  },
});
