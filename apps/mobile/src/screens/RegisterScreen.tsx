import type { AuthSessionResponse, RegisterDto } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import type { AuthScreenProps } from '../navigation';
import { colors, radius, spacing, typography } from '../theme';

export function RegisterScreen({ navigation }: AuthScreenProps<'Register'>) {
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [inviteCode, setInviteCode] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit() {
    if (!email.trim() || !password || !confirmPassword) {
      setError('请完整填写邮箱和密码。');
      haptics.warning();
      return;
    }
    if (password.length < 8) {
      setError('密码至少需要 8 位。');
      haptics.warning();
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致。');
      haptics.warning();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const dto: RegisterDto = {
        email: email.trim(),
        password,
        displayName: displayName.trim() || undefined,
        inviteCode: inviteCode.trim() || undefined,
      };
      const session = await apiFetch<AuthSessionResponse>('/auth/register', {
        method: 'POST',
        body: dto,
        anonymous: true,
      });
      haptics.success();
      await setSession(session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '注册失败，请稍后重试。');
      haptics.error();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <LinearGradient
            colors={['rgba(91, 124, 255, 0.22)', 'rgba(16, 28, 49, 0.96)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.hero}
          >
            <View style={styles.heroIcon}>
              <Ionicons
                name="person-add-outline"
                size={24}
                color={colors.primaryForeground}
              />
            </View>
            <Text style={styles.heroTitle}>创建 ComfyRemote 账号</Text>
            <Text style={styles.heroDesc}>
              注册后即可上传工作流、提交任务、管理图库，并使用 AI 增强分析功能。
            </Text>
          </LinearGradient>

          <View style={styles.form}>
            <TextField
              label="邮箱"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="请输入邮箱"
            />
            <TextField
              label="显示名称（可选）"
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="例如 JellyBook"
            />
            <TextField
              label="邀请码（可选）"
              value={inviteCode}
              onChangeText={setInviteCode}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="例如 CR12AB34CD"
            />
            <TextField
              label="密码"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="至少 8 位"
            />
            <TextField
              label="确认密码"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              placeholder="再次输入密码"
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Button
              title="注册并进入 ComfyRemote"
              loading={submitting}
              onPress={onSubmit}
            />
            <Pressable
              onPress={() => navigation.navigate('Login')}
              style={styles.footerLink}
            >
              <Text style={styles.footerLinkText}>已有账号？返回登录</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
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
  hero: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 21,
  },
  form: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  error: {
    ...typography.small,
    color: colors.destructive,
    lineHeight: 18,
  },
  footerLink: {
    alignSelf: 'center',
    paddingVertical: spacing.xs,
  },
  footerLinkText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '700',
  },
});
