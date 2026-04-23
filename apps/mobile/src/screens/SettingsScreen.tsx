import type {
  BillingOverview,
  ComfyConfigView,
  ListAnnouncementsResponse,
  ListMessagesResponse,
  UpdateSystemComfyDto,
  UpdateUserComfyDto,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader, Row } from '../components/Card';
import { TextField } from '../components/TextField';
import type { TabsScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

const SOURCE_LABEL: Record<ComfyConfigView['effective']['source'], string> = {
  user: '用户覆盖',
  system: '系统默认',
  env: '环境变量',
};

const SOURCE_COLOR: Record<ComfyConfigView['effective']['source'], string> = {
  user: colors.primary,
  system: colors.success,
  env: colors.muted,
};

interface ProbeResult {
  ok: boolean;
  baseUrl: string;
  source?: string;
  stats?: {
    system?: { comfyui_version?: string };
    devices?: Array<{ name?: string }>;
  };
  error?: string;
}

export function SettingsScreen({ navigation }: TabsScreenProps<'Settings'>) {
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);
  const isAdmin = me?.role === 'ADMIN';
  const queryClient = useQueryClient();

  const configQuery = useQuery({
    queryKey: ['settings', 'comfy'],
    queryFn: () => apiFetch<ComfyConfigView>('/settings/comfy'),
  });

  const billingQuery = useQuery({
    queryKey: ['billing', 'mobile', 'settings'],
    queryFn: () => apiFetch<BillingOverview>('/billing/me'),
  });

  const messagesQuery = useQuery({
    queryKey: ['messages', 'mobile', 'settings'],
    queryFn: () =>
      apiFetch<ListMessagesResponse>('/messages', {
        query: { limit: 10 },
      }),
    refetchInterval: 20_000,
  });

  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'mobile', 'settings'],
    queryFn: () =>
      apiFetch<ListAnnouncementsResponse>('/announcements/active', {
        query: {
          limit: 10,
          platform: 'ANDROID',
        },
      }),
    refetchInterval: 30_000,
  });

  const [userUrl, setUserUrl] = React.useState('');
  const [systemUrl, setSystemUrl] = React.useState('');
  const [probeUrl, setProbeUrl] = React.useState('');

  React.useEffect(() => {
    if (!configQuery.data) return;
    setUserUrl(configQuery.data.user.baseUrl ?? '');
    setSystemUrl(configQuery.data.system?.baseUrl ?? '');
  }, [configQuery.data]);

  const userMutation = useMutation({
    mutationFn: (body: UpdateUserComfyDto) =>
      apiFetch<ComfyConfigView>('/settings/comfy/user', {
        method: 'PATCH',
        body,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings', 'comfy'], data);
      toast.success('保存成功', '个人 ComfyUI 地址已更新');
    },
    onError: (error) => {
      toast.error('保存失败', getErrorMessage(error));
    },
  });

  const systemMutation = useMutation({
    mutationFn: (body: UpdateSystemComfyDto) =>
      apiFetch<ComfyConfigView>('/settings/comfy/system', {
        method: 'PATCH',
        body,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings', 'comfy'], data);
      toast.success('保存成功', '系统默认地址已更新');
    },
    onError: (error) => {
      toast.error('保存失败', getErrorMessage(error));
    },
  });

  const probeMutation = useMutation({
    mutationFn: (url?: string) =>
      apiFetch<ProbeResult>(
        url ? '/settings/comfy/probe-url' : '/settings/comfy/probe',
        { method: 'POST', body: url ? { baseUrl: url } : undefined },
      ),
    onSuccess: (data) => {
      if (!data.ok) {
        toast.error('连接失败', data.error ?? data.baseUrl);
        return;
      }
      const version = data.stats?.system?.comfyui_version;
      const device = data.stats?.devices?.[0]?.name;
      toast.success(
        '连接成功',
        [version && `ComfyUI ${version}`, device].filter(Boolean).join(' · ') ||
          data.baseUrl,
      );
    },
    onError: (error) => {
      toast.error('探测失败', getErrorMessage(error));
    },
  });

  const effective = configQuery.data?.effective;
  const billingStatus = billingQuery.data?.status;
  const unreadCount = messagesQuery.data?.unreadCount ?? 0;
  const activeAnnouncements = announcementsQuery.data?.items.length ?? 0;
  const planLabel =
    billingStatus?.currentPlanTier === 'PRO_INTERNAL' ? '付费内测' : '免费';
  const entitlementText = billingStatus?.isPaidActive
    ? '付费内测资格已生效，可在 Web 端提交自定义节点申请，仍需管理员审核后才能上线。'
    : '当前为免费用户，可继续使用平台内置与已审核能力，但不能申请自定义节点。';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={configQuery.isFetching && !configQuery.isPending}
            onRefresh={() => {
              configQuery.refetch();
              billingQuery.refetch();
              messagesQuery.refetch();
              announcementsQuery.refetch();
            }}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.28)', 'rgba(15, 30, 54, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.profileHero}
        >
          <View style={styles.profileTop}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {(me?.displayName ?? me?.email ?? 'C').slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>账户与环境</Text>
              <Text style={styles.heroName}>
                {me?.displayName ?? 'ComfyRemote 用户'}
              </Text>
              <Text style={styles.heroMeta} numberOfLines={1}>
                {me?.email ?? '未登录'}
              </Text>
            </View>
          </View>

          <View style={styles.heroStats}>
            <HeroStat
              icon="link-outline"
              label="当前来源"
              value={effective ? SOURCE_LABEL[effective.source] : '未配置'}
            />
            <HeroStat icon="card-outline" label="套餐" value={planLabel} />
            <HeroStat
              icon="mail-unread-outline"
              label="未读"
              value={String(unreadCount)}
            />
          </View>

          <View style={styles.heroActions}>
            {isAdmin ? (
              <Button
                title="进入管理后台"
                variant="secondary"
                size="sm"
                onPress={() => navigation.navigate('Admin')}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              title="退出登录"
              variant="ghost"
              size="sm"
              onPress={clear}
              style={isAdmin ? { flex: 1 } : undefined}
            />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="资格与通知" />
          <CardBody>
            <View style={styles.noticeCard}>
              <View style={styles.noticeHead}>
                <Ionicons
                  name={
                    billingStatus?.isPaidActive
                      ? 'checkmark-circle-outline'
                      : 'lock-closed-outline'
                  }
                  size={18}
                  color={
                    billingStatus?.isPaidActive
                      ? colors.success
                      : colors.warning
                  }
                />
                <Text style={styles.noticeTitle}>
                  {billingStatus?.isPaidActive
                    ? '付费内测资格已生效'
                    : '当前为免费用户'}
                </Text>
              </View>
              <Text style={styles.noticeText}>{entitlementText}</Text>
              <Text style={styles.noticeMeta}>
                当前有 {unreadCount} 条未读消息，{activeAnnouncements} 条生效公告。
              </Text>
            </View>
            <NavEntry
              icon="mail-open-outline"
              title="消息中心"
              subtitle={
                unreadCount > 0
                  ? `查看 ${unreadCount} 条未读消息和系统公告`
                  : '查看审核结果、维护通知和系统公告'
              }
              onPress={() => navigation.navigate('MessageCenter')}
            />
            <NavEntry
              icon="card-outline"
              title="套餐状态"
              subtitle={`当前套餐：${planLabel}，查看资格到期与历史记录`}
              onPress={() => navigation.navigate('Billing')}
            />
            <NavEntry
              icon="sparkles-outline"
              title="AI 能力中心"
              subtitle="查看 AI 付费资格、每日额度、可用模型和升级入口"
              onPress={() => navigation.navigate('AiCenter')}
            />
            <NavEntry
              icon="gift-outline"
              title="邀请好友"
              subtitle="复制邀请码和邀请链接，查看已注册与已付费的邀请记录"
              onPress={() => navigation.navigate('InviteFriends')}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="工作台入口" />
          <CardBody>
            <NavEntry
              icon="person-circle-outline"
              title="账户中心"
              subtitle="修改显示名称、密码与账号信息"
              onPress={() => navigation.navigate('AccountCenter')}
            />
            <NavEntry
              icon="cube-outline"
              title="资源中心"
              subtitle="查看当前 ComfyUI 的模型、LoRA、VAE 与 ControlNet"
              onPress={() => navigation.navigate('ResourceCenter')}
            />
            <NavEntry
              icon="extension-puzzle-outline"
              title="自定义节点申请"
              subtitle="付费内测用户可提交节点包，管理员审核通过后才能上线使用"
              onPress={() => navigation.navigate('CustomNodes')}
            />
            {isAdmin ? (
              <NavEntry
                icon="people-outline"
                title="成员与权限"
                subtitle="筛选成员、调整角色、查看用量"
                onPress={() => navigation.navigate('TeamCenter')}
              />
            ) : null}
          </CardBody>
        </Card>

        {configQuery.isPending ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.muted} />
          </View>
        ) : configQuery.isError ? (
          <Card>
            <CardBody>
              <Text style={styles.error}>
                加载失败：
                {configQuery.error instanceof Error
                  ? configQuery.error.message
                  : '未知错误'}
              </Text>
              <Button
                title="重试"
                variant="secondary"
                onPress={() => configQuery.refetch()}
              />
            </CardBody>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader
                title="当前生效连接"
                right={
                  effective ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: `${SOURCE_COLOR[effective.source]}22`,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: SOURCE_COLOR[effective.source] },
                        ]}
                      />
                      <Text
                        style={[
                          styles.badgeText,
                          { color: SOURCE_COLOR[effective.source] },
                        ]}
                      >
                        {SOURCE_LABEL[effective.source]}
                      </Text>
                    </View>
                  ) : undefined
                }
              />
              <CardBody>
                <Row label="HTTP" value={effective?.baseUrl ?? '-'} />
                <Row label="WebSocket" value={effective?.wsUrl ?? '-'} />
                <Button
                  title="测试当前连接"
                  size="sm"
                  variant="secondary"
                  loading={
                    probeMutation.isPending && probeMutation.variables === undefined
                  }
                  onPress={() => probeMutation.mutate(undefined)}
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="我的 ComfyUI 地址" />
              <CardBody>
                <Text style={styles.hint}>
                  为当前账号配置专属 ComfyUI 地址。留空时自动回落到系统默认配置。
                </Text>
                <TextField
                  label="Base URL"
                  placeholder="https://your-comfyui.example.com"
                  value={userUrl}
                  onChangeText={setUserUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <Button
                  title="保存个人地址"
                  loading={userMutation.isPending}
                  onPress={() =>
                    userMutation.mutate({
                      baseUrl: userUrl.trim() ? userUrl.trim() : null,
                    })
                  }
                />
              </CardBody>
            </Card>

            {isAdmin ? (
              <Card>
                <CardHeader title="系统默认地址" />
                <CardBody>
                  <Text style={styles.hint}>
                    这个地址会作为普通用户的默认连接配置。留空则回落到环境变量。
                  </Text>
                  <TextField
                    label="System Base URL"
                    placeholder="https://default-comfyui.example.com"
                    value={systemUrl}
                    onChangeText={setSystemUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Button
                    title="保存系统默认地址"
                    loading={systemMutation.isPending}
                    onPress={() =>
                      systemMutation.mutate({
                        baseUrl: systemUrl.trim() ? systemUrl.trim() : null,
                      })
                    }
                  />
                </CardBody>
              </Card>
            ) : null}

            <Card>
              <CardHeader title="地址探测" />
              <CardBody>
                <TextField
                  label="临时探测地址"
                  placeholder="输入任意 ComfyUI 地址做探测"
                  value={probeUrl}
                  onChangeText={setProbeUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <Button
                  title="探测该地址"
                  variant="secondary"
                  loading={
                    probeMutation.isPending &&
                    probeMutation.variables === probeUrl.trim()
                  }
                  disabled={!probeUrl.trim()}
                  onPress={() => probeMutation.mutate(probeUrl.trim())}
                />
              </CardBody>
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroStat({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
}) {
  return (
    <View style={styles.heroStat}>
      <Ionicons name={icon} size={16} color={colors.primaryForeground} />
      <Text style={styles.heroStatValue}>{value}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

function NavEntry({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.navEntry, pressed && styles.pressed]}
    >
      <View style={styles.navIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.navTitle}>{title}</Text>
        <Text style={styles.navSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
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
  scroll: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
  },
  profileHero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.h2,
    color: colors.primaryForeground,
    fontWeight: '800',
  },
  eyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroName: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroMeta: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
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
    marginTop: 8,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  heroActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  noticeCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  noticeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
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
  },
  navEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  navIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardAlt,
  },
  navTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  navSubtitle: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 18,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  badgeText: {
    ...typography.small,
    fontWeight: '700',
  },
  hint: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  error: {
    ...typography.body,
    color: colors.destructive,
  },
  pressed: {
    opacity: 0.82,
  },
});
