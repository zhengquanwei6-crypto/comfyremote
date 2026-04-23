import type {
  AdminUserUsage,
  ListUsersResponse,
  Me,
} from '@comfyremote/shared';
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
import { Card, CardBody, CardHeader } from '../components/Card';
import { TextField } from '../components/TextField';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type RoleFilter = '' | 'USER' | 'ADMIN';
type ActiveFilter = '' | 'true' | 'false';

export function TeamCenterScreen(_: StackScreenProps<'TeamCenter'>) {
  const me = useAuthStore((s) => s.me);
  const isAdmin = me?.role === 'ADMIN';
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState('');
  const [role, setRole] = React.useState<RoleFilter>('');
  const [isActive, setIsActive] = React.useState<ActiveFilter>('');
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['team-center', 'users', search, role, isActive],
    enabled: isAdmin,
    queryFn: () =>
      apiFetch<ListUsersResponse>('/admin/users', {
        query: {
          limit: 100,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(role ? { role } : {}),
          ...(isActive ? { isActive } : {}),
        },
      }),
  });

  const usageQuery = useQuery({
    queryKey: ['team-center', 'usage', selectedUserId],
    enabled: Boolean(isAdmin && selectedUserId),
    queryFn: () => apiFetch<AdminUserUsage>(`/admin/users/${selectedUserId}/usage`),
  });

  const updateUserMutation = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: string;
      body: Partial<Pick<Me, 'role' | 'isActive'>>;
    }) =>
      apiFetch<Me>(`/admin/users/${userId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (_, vars) => {
      haptics.success();
      toast.success('成员信息已更新');
      queryClient.invalidateQueries({ queryKey: ['team-center', 'users'] });
      queryClient.invalidateQueries({
        queryKey: ['team-center', 'usage', vars.userId],
      });
    },
    onError: (error) => {
      haptics.error();
      toast.error('更新失败', getErrorMessage(error));
    },
  });

  const users = usersQuery.data?.items ?? [];
  const selectedUser = users.find((item) => item.id === selectedUserId) ?? null;

  function toggleUserActive(user: Me) {
    const next = !user.isActive;
    Alert.alert(
      next ? '启用成员' : '禁用成员',
      `${next ? '确认启用' : '确认禁用'} ${user.email} 吗？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: next ? '启用' : '禁用',
          style: next ? 'default' : 'destructive',
          onPress: () =>
            updateUserMutation.mutate({
              userId: user.id,
              body: { isActive: next },
            }),
        },
      ],
    );
  }

  function toggleUserRole(user: Me) {
    const nextRole = user.role === 'ADMIN' ? 'USER' : 'ADMIN';
    Alert.alert(
      '调整角色',
      `确认把 ${user.email} 调整为 ${nextRole} 吗？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认调整',
          onPress: () =>
            updateUserMutation.mutate({
              userId: user.id,
              body: { role: nextRole },
            }),
        },
      ],
    );
  }

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.root} edges={['bottom']}>
        <View style={styles.emptyWrap}>
          <Ionicons name="shield-outline" size={30} color={colors.muted} />
          <Text style={styles.emptyTitle}>仅管理员可查看成员与权限</Text>
          <Text style={styles.emptyBody}>
            当前账号没有团队管理权限。登录管理员账号后，可以在这里查看成员、角色和使用情况。
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              (usersQuery.isFetching && !usersQuery.isPending) ||
              (usageQuery.isFetching && !usageQuery.isPending)
            }
            onRefresh={() => {
              usersQuery.refetch();
              usageQuery.refetch();
            }}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.26)', 'rgba(13, 28, 50, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>成员与权限</Text>
          <Text style={styles.heroTitle}>查看成员状态与用量概览</Text>
          <Text style={styles.heroDesc}>
            这里直接复用当前后端管理员能力，可以按成员筛选、调整角色、启停账户，并查看任务与资源使用情况。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat label="成员数" value={String(users.length)} />
            <HeroStat
              label="管理员"
              value={String(users.filter((item) => item.role === 'ADMIN').length)}
            />
            <HeroStat
              label="可用账户"
              value={String(users.filter((item) => item.isActive).length)}
            />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="筛选成员" />
          <CardBody>
            <TextField
              label="搜索"
              value={search}
              onChangeText={setSearch}
              placeholder="按邮箱或显示名称搜索"
            />
            <FilterRow
              label="角色"
              value={role}
              options={[
                { value: '', label: '全部' },
                { value: 'USER', label: '普通用户' },
                { value: 'ADMIN', label: '管理员' },
              ]}
              onChange={(value) => setRole(value as RoleFilter)}
            />
            <FilterRow
              label="状态"
              value={isActive}
              options={[
                { value: '', label: '全部' },
                { value: 'true', label: '启用' },
                { value: 'false', label: '已禁用' },
              ]}
              onChange={(value) => setIsActive(value as ActiveFilter)}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="成员列表" />
          <CardBody>
            {users.length === 0 ? (
              <Text style={styles.emptyBody}>当前没有匹配的成员。</Text>
            ) : (
              users.map((user) => (
                <Pressable
                  key={user.id}
                  onPress={() => setSelectedUserId(user.id)}
                  style={[
                    styles.userRow,
                    selectedUserId === user.id && styles.userRowActive,
                  ]}
                >
                  <View style={styles.avatarMini}>
                    <Text style={styles.avatarMiniText}>
                      {(user.displayName ?? user.email).slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.userTitleRow}>
                      <Text style={styles.userName}>
                        {user.displayName ?? user.email}
                      </Text>
                      <RolePill role={user.role} />
                      {!user.isActive ? <StatePill label="已禁用" destructive /> : null}
                    </View>
                    <Text style={styles.userMeta}>{user.email}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                </Pressable>
              ))
            )}
          </CardBody>
        </Card>

        {selectedUser ? (
          <Card>
            <CardHeader title="成员详情" />
            <CardBody>
              <View style={styles.selectedTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.selectedName}>
                    {selectedUser.displayName ?? selectedUser.email}
                  </Text>
                  <Text style={styles.selectedMeta}>{selectedUser.email}</Text>
                </View>
                <View style={styles.selectedActions}>
                  <Button
                    title={selectedUser.isActive ? '禁用' : '启用'}
                    size="sm"
                    variant={selectedUser.isActive ? 'ghost' : 'secondary'}
                    onPress={() => toggleUserActive(selectedUser)}
                  />
                  <Button
                    title={selectedUser.role === 'ADMIN' ? '设为用户' : '设为管理员'}
                    size="sm"
                    variant="secondary"
                    onPress={() => toggleUserRole(selectedUser)}
                  />
                </View>
              </View>

              {usageQuery.isPending ? (
                <Text style={styles.hint}>正在加载该成员的使用概览...</Text>
              ) : usageQuery.data ? (
                <>
                  <UsageGrid usage={usageQuery.data} />
                  <Text style={styles.hint}>
                    最近任务时间：
                    {usageQuery.data.lastJobAt
                      ? new Date(usageQuery.data.lastJobAt).toLocaleString()
                      : '暂无'}
                  </Text>
                </>
              ) : (
                <Text style={styles.hint}>还没有读取到该成员的用量信息。</Text>
              )}
            </CardBody>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function FilterRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.filterBlock}>
      <Text style={styles.filterLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((item) => (
          <Pressable
            key={item.value || 'all'}
            onPress={() => onChange(item.value)}
            style={[styles.chip, value === item.value && styles.chipActive]}
          >
            <Text style={[styles.chipText, value === item.value && styles.chipTextActive]}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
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

function RolePill({ role }: { role: Me['role'] }) {
  const isAdmin = role === 'ADMIN';
  return (
    <View style={[styles.rolePill, isAdmin && styles.rolePillAdmin]}>
      <Text style={[styles.rolePillText, isAdmin && styles.rolePillTextAdmin]}>
        {isAdmin ? '管理员' : '普通用户'}
      </Text>
    </View>
  );
}

function StatePill({
  label,
  destructive,
}: {
  label: string;
  destructive?: boolean;
}) {
  return (
    <View style={[styles.statePill, destructive && styles.statePillDestructive]}>
      <Text
        style={[
          styles.statePillText,
          destructive && styles.statePillTextDestructive,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function UsageGrid({ usage }: { usage: AdminUserUsage }) {
  const items = [
    { label: '总任务', value: usage.jobs.total },
    { label: '成功率', value: `${Math.round(usage.jobs.successRate * 100)}%` },
    { label: '工作流', value: usage.workflows.total },
    { label: '输出资产', value: usage.assets.outputs },
  ];
  return (
    <View style={styles.usageGrid}>
      {items.map((item) => (
        <View key={item.label} style={styles.usageCard}>
          <Text style={styles.usageValue}>{item.value}</Text>
          <Text style={styles.usageLabel}>{item.label}</Text>
        </View>
      ))}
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
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.h3,
    color: colors.foreground,
    textAlign: 'center',
  },
  emptyBody: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 21,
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
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  filterBlock: {
    gap: spacing.xs,
  },
  filterLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  chipTextActive: {
    color: colors.primaryForeground,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  userRowActive: {
    borderWidth: 1,
    borderColor: colors.primary,
  },
  avatarMini: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  avatarMiniText: {
    ...typography.body,
    color: colors.primaryForeground,
    fontWeight: '800',
  },
  userTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  userName: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  userMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  rolePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.card,
  },
  rolePillAdmin: {
    backgroundColor: 'rgba(91, 124, 255, 0.16)',
  },
  rolePillText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  rolePillTextAdmin: {
    color: colors.primaryForeground,
  },
  statePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.card,
  },
  statePillDestructive: {
    backgroundColor: colors.destructiveBg,
  },
  statePillText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  statePillTextDestructive: {
    color: colors.destructive,
  },
  selectedTop: {
    gap: spacing.md,
  },
  selectedName: {
    ...typography.h3,
    color: colors.foreground,
  },
  selectedMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  selectedActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  usageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  usageCard: {
    minWidth: '47%',
    flexGrow: 1,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  usageValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  usageLabel: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  hint: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
});
