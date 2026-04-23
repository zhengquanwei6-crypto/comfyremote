import type {
  ListAnnouncementsResponse,
  ListMessagesResponse,
} from '@comfyremote/shared';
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
import { colors, radius, spacing, typography } from '../theme';

type InboxFilter = 'all' | 'unread';

export function MessageCenterScreen(_: StackScreenProps<'MessageCenter'>) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = React.useState<InboxFilter>('all');

  const messagesQuery = useQuery({
    queryKey: ['messages', 'mobile', filter],
    queryFn: () =>
      apiFetch<ListMessagesResponse>('/messages', {
        query: {
          limit: 50,
          unreadOnly: filter === 'unread' ? true : undefined,
        },
      }),
    refetchInterval: 20_000,
  });

  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'mobile'],
    queryFn: () =>
      apiFetch<ListAnnouncementsResponse>('/announcements/active', {
        query: {
          limit: 20,
          platform: 'ANDROID',
        },
      }),
    refetchInterval: 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (messageId: string) =>
      apiFetch(`/messages/${messageId}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', 'mobile'] });
    },
    onError: (error) => {
      console.warn('markRead failed', getErrorMessage(error));
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiFetch('/messages/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', 'mobile'] });
    },
  });

  const acknowledgeMutation = useMutation({
    mutationFn: (announcementId: string) =>
      apiFetch(`/announcements/${announcementId}/ack`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements', 'mobile'] });
    },
  });

  const messages = messagesQuery.data?.items ?? [];
  const announcements = announcementsQuery.data?.items ?? [];
  const unreadCount = messagesQuery.data?.unreadCount ?? 0;

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              (messagesQuery.isFetching && !messagesQuery.isPending) ||
              (announcementsQuery.isFetching && !announcementsQuery.isPending)
            }
            onRefresh={() => {
              messagesQuery.refetch();
              announcementsQuery.refetch();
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
          <Text style={styles.eyebrow}>站内消息</Text>
          <Text style={styles.heroTitle}>更新通知与审核结果</Text>
          <Text style={styles.heroDesc}>
            这里会汇总系统公告、自定义节点审核结果、资格变更提醒和维护通知。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat label="未读消息" value={String(unreadCount)} />
            <HeroStat label="有效公告" value={String(announcements.length)} />
          </View>
          <Button
            title="全部标记已读"
            variant="secondary"
            size="sm"
            disabled={unreadCount === 0}
            loading={markAllMutation.isPending}
            onPress={() => markAllMutation.mutate()}
          />
        </LinearGradient>

        <Card>
          <CardHeader title="公告" />
          <CardBody>
            {announcements.length === 0 ? (
              <Text style={styles.hint}>当前没有生效公告。</Text>
            ) : (
              announcements.map((announcement) => {
                const needsAck =
                  announcement.requiresAck && !announcement.acknowledgedAt;
                return (
                  <View key={announcement.id} style={styles.itemCard}>
                    <View style={styles.itemHead}>
                      <Text style={styles.itemTitle}>{announcement.title}</Text>
                      <View
                        style={[
                          styles.badge,
                          announcement.isPinned && styles.badgePinned,
                        ]}
                      >
                        <Text style={styles.badgeText}>
                          {announcement.isPinned ? '置顶' : announcement.type}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.itemContent}>{announcement.content}</Text>
                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>
                        生效于 {new Date(announcement.startsAt).toLocaleString()}
                      </Text>
                      {announcement.endsAt ? (
                        <Text style={styles.metaText}>
                          截止 {new Date(announcement.endsAt).toLocaleString()}
                        </Text>
                      ) : null}
                    </View>
                    {needsAck ? (
                      <Button
                        title="确认已读"
                        size="sm"
                        loading={
                          acknowledgeMutation.isPending &&
                          acknowledgeMutation.variables === announcement.id
                        }
                        onPress={() => acknowledgeMutation.mutate(announcement.id)}
                      />
                    ) : announcement.acknowledgedAt ? (
                      <Text style={styles.okText}>你已确认这条公告</Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="消息"
            right={
              <View style={styles.filterRow}>
                <FilterChip
                  label="全部"
                  active={filter === 'all'}
                  onPress={() => setFilter('all')}
                />
                <FilterChip
                  label="未读"
                  active={filter === 'unread'}
                  onPress={() => setFilter('unread')}
                />
              </View>
            }
          />
          <CardBody>
            {messages.length === 0 ? (
              <EmptyState
                icon="i"
                title="当前没有消息"
                description="系统审核、资格调整和版本更新都会显示在这里。"
              />
            ) : (
              messages.map((message) => (
                <Pressable
                  key={message.id}
                  onPress={() => {
                    if (!message.isRead) {
                      markReadMutation.mutate(message.id);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.itemCard,
                    !message.isRead && styles.unreadCard,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.itemHead}>
                    <Text style={styles.itemTitle}>{message.title}</Text>
                    {!message.isRead ? (
                      <View style={styles.unreadDot} />
                    ) : (
                      <Ionicons
                        name="checkmark-circle-outline"
                        size={16}
                        color={colors.success}
                      />
                    )}
                  </View>
                  <Text style={styles.itemContent}>{message.content}</Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaText}>
                      {new Date(message.createdAt).toLocaleString()}
                    </Text>
                    <Text style={styles.metaText}>{message.type}</Text>
                  </View>
                  {message.linkUrl ? (
                    <Text style={styles.linkText}>关联入口：{message.linkUrl}</Text>
                  ) : null}
                </Pressable>
              ))
            )}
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
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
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
  hint: {
    ...typography.small,
    color: colors.muted,
  },
  itemCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  unreadCard: {
    borderColor: colors.primary,
  },
  itemHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  itemTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
    flex: 1,
  },
  itemContent: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  metaText: {
    ...typography.small,
    color: colors.muted,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.card,
  },
  badgePinned: {
    backgroundColor: colors.primary,
  },
  badgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  okText: {
    ...typography.small,
    color: colors.success,
    fontWeight: '700',
  },
  linkText: {
    ...typography.small,
    color: colors.primary,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
    marginTop: 4,
  },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
  },
  filterChipText: {
    ...typography.small,
    color: colors.muted,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: colors.primaryForeground,
  },
  pressed: {
    opacity: 0.86,
  },
});
