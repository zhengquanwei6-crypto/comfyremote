import type {
  ComfyConfigView,
  UpdateSystemComfyDto,
  UpdateUserComfyDto,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  ActivityIndicator,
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
import { ApiError, apiFetch } from '../lib/api-client';
import { toast } from '../lib/stores/toast-store';
import { useAuthStore } from '../lib/stores/auth-store';
import { colors, radius, spacing, typography } from '../theme';
import type { StackScreenProps } from '../navigation';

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

export function SettingsScreen(_: StackScreenProps<'Settings'>) {
  const me = useAuthStore((s) => s.me);
  const isAdmin = me?.role === 'ADMIN';
  const qc = useQueryClient();

  const cfg = useQuery({
    queryKey: ['settings', 'comfy'],
    queryFn: () => apiFetch<ComfyConfigView>('/settings/comfy'),
  });

  const [userUrl, setUserUrl] = React.useState('');
  const [systemUrl, setSystemUrl] = React.useState('');
  const [probeUrl, setProbeUrl] = React.useState('');

  // Sync local inputs whenever server state changes.
  React.useEffect(() => {
    if (cfg.data) {
      setUserUrl(cfg.data.user.baseUrl ?? '');
      setSystemUrl(cfg.data.system?.baseUrl ?? '');
    }
  }, [cfg.data]);

  const userMut = useMutation({
    mutationFn: (body: UpdateUserComfyDto) =>
      apiFetch<ComfyConfigView>('/settings/comfy/user', {
        method: 'PATCH',
        body,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'comfy'], data);
      toast.success('已保存', '个人 ComfyUI 地址已更新');
    },
    onError: (e) => {
      toast.error('保存失败', errMsg(e));
    },
  });

  const systemMut = useMutation({
    mutationFn: (body: UpdateSystemComfyDto) =>
      apiFetch<ComfyConfigView>('/settings/comfy/system', {
        method: 'PATCH',
        body,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'comfy'], data);
      toast.success('已保存', '系统默认地址已更新');
    },
    onError: (e) => {
      toast.error('保存失败', errMsg(e));
    },
  });

  const probeMut = useMutation({
    mutationFn: (url?: string) =>
      apiFetch<ProbeResult>(
        url ? '/settings/comfy/probe-url' : '/settings/comfy/probe',
        { method: 'POST', body: url ? { baseUrl: url } : undefined },
      ),
    onSuccess: (data) => {
      if (data.ok) {
        const ver = data.stats?.system?.comfyui_version;
        const dev = data.stats?.devices?.[0]?.name;
        toast.success(
          '连接成功',
          [ver && `ComfyUI ${ver}`, dev].filter(Boolean).join(' · ') ||
            data.baseUrl,
        );
      } else {
        toast.error('连接失败', data.error ?? data.baseUrl);
      }
    },
    onError: (e) => toast.error('探测失败', errMsg(e)),
  });

  const effective = cfg.data?.effective;

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={cfg.isFetching && !cfg.isPending}
            onRefresh={() => cfg.refetch()}
            tintColor={colors.muted}
          />
        }
      >
        {cfg.isPending ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.muted} />
          </View>
        ) : cfg.isError ? (
          <Card style={styles.card}>
            <CardBody>
              <Text style={styles.error}>
                加载失败:{' '}
                {cfg.error instanceof Error ? cfg.error.message : '未知错误'}
              </Text>
              <Button
                title="重试"
                variant="secondary"
                onPress={() => cfg.refetch()}
              />
            </CardBody>
          </Card>
        ) : (
          <>
            {/* Effective status ------------------------------------------------ */}
            <Card style={styles.card}>
              <CardHeader
                title="当前生效"
                right={
                  effective ? (
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: SOURCE_COLOR[effective.source] + '22' },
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
                <View style={styles.rowButtons}>
                  <Button
                    title="测试当前连接"
                    size="sm"
                    variant="secondary"
                    loading={probeMut.isPending && probeMut.variables === undefined}
                    onPress={() => probeMut.mutate(undefined)}
                    leftIcon={
                      <Ionicons name="pulse" size={14} color={colors.foreground} />
                    }
                  />
                </View>
              </CardBody>
            </Card>

            {/* User override --------------------------------------------------- */}
            <Card style={styles.card}>
              <CardHeader title="我的 ComfyUI 地址" />
              <CardBody>
                <Text style={styles.hint}>
                  为你的账号设置自定义的 ComfyUI 地址。留空表示使用系统默认。
                </Text>
                <TextField
                  label="Base URL"
                  placeholder="https://your-comfyui.example.com"
                  value={userUrl}
                  onChangeText={setUserUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <View style={styles.rowButtons}>
                  <Button
                    title="保存"
                    loading={userMut.isPending}
                    onPress={() => {
                      const v = userUrl.trim();
                      userMut.mutate({ baseUrl: v.length === 0 ? null : v });
                    }}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="清除"
                    variant="ghost"
                    disabled={!cfg.data?.user.baseUrl}
                    onPress={() => {
                      setUserUrl('');
                      userMut.mutate({ baseUrl: null });
                    }}
                  />
                </View>
                <View style={styles.rowButtons}>
                  <Button
                    title="测试此地址"
                    size="sm"
                    variant="secondary"
                    disabled={userUrl.trim().length === 0}
                    loading={
                      probeMut.isPending &&
                      typeof probeMut.variables === 'string' &&
                      probeMut.variables === userUrl.trim()
                    }
                    onPress={() => probeMut.mutate(userUrl.trim())}
                    leftIcon={
                      <Ionicons name="pulse" size={14} color={colors.foreground} />
                    }
                  />
                </View>
              </CardBody>
            </Card>

            {/* System default (admin only) ------------------------------------ */}
            {isAdmin && (
              <Card style={styles.card}>
                <CardHeader
                  title="系统默认地址"
                  right={
                    <View style={styles.adminBadge}>
                      <Ionicons
                        name="shield-checkmark"
                        size={12}
                        color={colors.warning}
                      />
                      <Text style={styles.adminBadgeText}>仅管理员</Text>
                    </View>
                  }
                />
                <CardBody>
                  <Text style={styles.hint}>
                    所有未设置自定义地址的用户都会使用这里的地址。留空则回落到环境变量。
                  </Text>
                  <TextField
                    label="Base URL"
                    placeholder="https://comfyui.example.com"
                    value={systemUrl}
                    onChangeText={setSystemUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                  <View style={styles.rowButtons}>
                    <Button
                      title="保存"
                      loading={systemMut.isPending}
                      onPress={() => {
                        const v = systemUrl.trim();
                        systemMut.mutate({ baseUrl: v.length === 0 ? null : v });
                      }}
                      style={{ flex: 1 }}
                    />
                    <Button
                      title="清除"
                      variant="ghost"
                      disabled={!cfg.data?.system?.baseUrl}
                      onPress={() => {
                        setSystemUrl('');
                        systemMut.mutate({ baseUrl: null });
                      }}
                    />
                  </View>
                </CardBody>
              </Card>
            )}

            {/* Probe any URL --------------------------------------------------- */}
            <Card style={styles.card}>
              <CardHeader title="探测任意地址" />
              <CardBody>
                <Text style={styles.hint}>
                  在保存之前测试一个 ComfyUI 地址是否可达。
                </Text>
                <TextField
                  label="Base URL"
                  placeholder="https://another.comfyui.example.com"
                  value={probeUrl}
                  onChangeText={setProbeUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <Button
                  title="探测"
                  variant="secondary"
                  disabled={probeUrl.trim().length === 0}
                  loading={
                    probeMut.isPending &&
                    typeof probeMut.variables === 'string' &&
                    probeMut.variables === probeUrl.trim()
                  }
                  onPress={() => probeMut.mutate(probeUrl.trim())}
                />
              </CardBody>
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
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
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  card: {},
  hint: {
    ...typography.small,
    color: colors.muted,
  },
  error: {
    ...typography.body,
    color: colors.destructive,
    marginBottom: spacing.sm,
  },
  rowButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    ...typography.small,
    fontWeight: '600',
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.warningBg,
  },
  adminBadgeText: {
    ...typography.small,
    color: colors.warning,
    fontWeight: '600',
  },
});
