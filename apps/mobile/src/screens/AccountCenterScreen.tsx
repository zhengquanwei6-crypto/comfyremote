import type { AuthMeResponse } from '@comfyremote/shared';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as React from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader, Row } from '../components/Card';
import { TextField } from '../components/TextField';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { API_BASE_URL } from '../lib/config';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

export function AccountCenterScreen(_: StackScreenProps<'AccountCenter'>) {
  const me = useAuthStore((s) => s.me);
  const setMe = useAuthStore((s) => s.setMe);

  const [displayName, setDisplayName] = React.useState(me?.displayName ?? '');
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');

  React.useEffect(() => {
    setDisplayName(me?.displayName ?? '');
  }, [me?.displayName]);

  const profileMutation = useMutation({
    mutationFn: async () =>
      apiFetch<AuthMeResponse>('/auth/profile', {
        method: 'PATCH',
        body: { displayName: displayName.trim() },
      }),
    onSuccess: async (data) => {
      await setMe(data.user);
      haptics.success();
      toast.success('资料已更新');
    },
    onError: (error) => {
      toast.error('更新失败', getErrorMessage(error));
    },
  });

  const passwordMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword,
          newPassword,
        },
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      haptics.success();
      toast.success('密码已修改');
    },
    onError: (error) => {
      toast.error('修改失败', getErrorMessage(error));
    },
  });

  async function copyUserId() {
    if (!me?.id) return;
    await Clipboard.setStringAsync(me.id);
    haptics.selection();
    toast.success('用户 ID 已复制');
  }

  function submitPassword() {
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error('请完整填写密码信息');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    Alert.alert('确认修改密码', '修改后需要使用新密码重新登录。', [
      { text: '取消', style: 'cancel' },
      { text: '确认修改', onPress: () => passwordMutation.mutate() },
    ]);
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.26)', 'rgba(13, 28, 50, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroTop}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {(me?.displayName ?? me?.email ?? 'C').slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>账户中心</Text>
              <Text style={styles.heroTitle}>
                {me?.displayName ?? 'ComfyRemote 用户'}
              </Text>
              <Text style={styles.heroDesc}>{me?.email ?? '未登录'}</Text>
            </View>
          </View>

          <View style={styles.heroStats}>
            <HeroStat
              icon="shield-checkmark-outline"
              label="角色"
              value={me?.role ?? '-'}
            />
            <HeroStat
              icon="pulse-outline"
              label="状态"
              value={me?.isActive ? '正常' : '已停用'}
            />
          </View>

          <View style={styles.heroActions}>
            <Button
              title="复制用户 ID"
              size="sm"
              variant="secondary"
              onPress={copyUserId}
              leftIcon={
                <Ionicons
                  name="copy-outline"
                  size={14}
                  color={colors.foreground}
                />
              }
            />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="基本资料" />
          <CardBody>
            <TextField
              label="显示名称"
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="请输入显示名称"
            />
            <Row label="邮箱" value={me?.email ?? '-'} />
            <Row
              label="注册时间"
              value={me?.createdAt ? new Date(me.createdAt).toLocaleDateString() : '-'}
            />
            <Row
              label="最近登录"
              value={me?.lastLoginAt ? new Date(me.lastLoginAt).toLocaleString() : '暂无'}
            />
            <Button
              title="保存资料"
              loading={profileMutation.isPending}
              disabled={
                !displayName.trim() || displayName.trim() === (me?.displayName ?? '')
              }
              onPress={() => profileMutation.mutate()}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="安全设置" />
          <CardBody>
            <Text style={styles.hint}>
              密码修改会立即生效。为了降低风险，请保持新密码长度不少于 8 位。
            </Text>
            <TextField
              label="当前密码"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              placeholder="请输入当前密码"
            />
            <TextField
              label="新密码"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="请输入新密码"
            />
            <TextField
              label="确认新密码"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              placeholder="请再次输入新密码"
            />
            <Button
              title="修改密码"
              variant="secondary"
              loading={passwordMutation.isPending}
              onPress={submitPassword}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="应用信息" />
          <CardBody>
            <Row label="当前版本" value={Constants.expoConfig?.version ?? '未知'} />
            <Row label="API 地址" value={API_BASE_URL} />
            <Text style={styles.hint}>
              这里展示的是当前客户端绑定的后端地址，方便你排查环境和更新链路。
            </Text>
          </CardBody>
        </Card>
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
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(255,255,255,0.15)',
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
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
    marginTop: 2,
  },
  heroDesc: {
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
  },
  hint: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
});
