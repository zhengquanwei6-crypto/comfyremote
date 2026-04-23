import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthSessionResponse } from '@comfyremote/shared';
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
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { ApiError, apiFetch } from '../lib/api-client';
import { API_BASE_URL } from '../lib/config';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import type { AuthScreenProps } from '../navigation';
import { colors, radius, spacing, typography } from '../theme';

export function LoginScreen({ navigation }: AuthScreenProps<'Login'>) {
  const insets = useSafeAreaInsets();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [loginSuccess, setLoginSuccess] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    email?: string;
    password?: string;
    form?: string;
  }>({});

  React.useEffect(() => {
    (async () => {
      try {
        const savedEmail = await AsyncStorage.getItem('login_saved_email');
        if (savedEmail) {
          setEmail(savedEmail);
          setRemember(true);
        }
        await AsyncStorage.removeItem('login_credentials');
      } catch {
        // ignore storage read failures
      }
    })();
  }, []);

  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }],
  }));

  const checkScale = useSharedValue(0);
  React.useEffect(() => {
    if (loginSuccess) {
      checkScale.value = withSpring(1, {
        mass: 0.6,
        damping: 10,
        stiffness: 150,
      });
    }
  }, [checkScale, loginSuccess]);

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  function runShake() {
    shake.value = withSequence(
      withTiming(-8, { duration: 60 }),
      withTiming(8, { duration: 60 }),
      withTiming(-5, { duration: 60 }),
      withTiming(5, { duration: 60 }),
      withTiming(0, { duration: 60 }),
    );
  }

  async function onSubmit() {
    const fieldErrors: typeof errors = {};
    if (!email.trim()) fieldErrors.email = '请输入账号';
    if (!password) fieldErrors.password = '请输入密码';
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      runShake();
      haptics.warning();
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await apiFetch<AuthSessionResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
        anonymous: true,
      });

      if (remember) {
        await AsyncStorage.setItem('login_saved_email', email);
      } else {
        await AsyncStorage.removeItem('login_saved_email');
      }

      haptics.success();
      setLoginSuccess(true);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await setSession(res);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : (err as Error).message;
      setErrors({ form: message });
      runShake();
      haptics.error();
    } finally {
      setSubmitting(false);
    }
  }

  if (loginSuccess) {
    return (
      <View style={[styles.root, styles.successRoot]}>
        <Animated.View
          entering={FadeIn.duration(200)}
          style={[styles.successCircle, checkStyle]}
        >
          <Ionicons
            name="checkmark"
            size={40}
            color={colors.primaryForeground}
          />
        </Animated.View>
        <Animated.Text
          entering={FadeIn.delay(200).duration(300)}
          style={styles.successText}
        >
          登录成功
        </Animated.Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}
    >
      <LinearGradient
        colors={[
          'rgba(91, 124, 255, 0.14)',
          'transparent',
          'rgba(91, 124, 255, 0.05)',
        ]}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: insets.top + spacing.xxl,
            paddingBottom: insets.bottom + spacing.xxl,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View
          entering={FadeInUp.duration(420).springify().damping(16)}
          style={styles.brandWrap}
        >
          <LinearGradient
            colors={['rgba(91, 124, 255, 0.95)', 'rgba(129, 97, 255, 0.92)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.logoIcon}
          >
            <Text style={styles.logoLetter}>C</Text>
          </LinearGradient>
          <Text style={styles.brand}>ComfyRemote</Text>
          <Text style={styles.subtitle}>
            移动优先的 ComfyUI 智能远程控制台
          </Text>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(80).duration(360)}
          style={styles.heroCard}
        >
          <Text style={styles.heroEyebrow}>欢迎回来</Text>
          <Text style={styles.heroTitle}>登录你的工作台</Text>
          <Text style={styles.heroDesc}>
            登录后可以继续查看任务、运行工作流、管理输出结果，并同步你的 ComfyUI 连接配置。
          </Text>
          <View style={styles.heroStats}>
            <HeroPill icon="apps-outline" label="工作流" />
            <HeroPill icon="sparkles-outline" label="AI 分析" />
            <HeroPill icon="images-outline" label="结果图库" />
          </View>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(140).duration(380).springify()}
          style={[styles.formCard, shakeStyle]}
        >
          <Text style={styles.formTitle}>账户登录</Text>
          <Text style={styles.formSubtitle}>
            使用你的 ComfyRemote 账号继续。
          </Text>

          <TextField
            label="账号"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              if (errors.email) {
                setErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="请输入账号邮箱"
            returnKeyType="next"
            error={errors.email}
          />

          <TextField
            label="密码"
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              if (errors.password) {
                setErrors((prev) => ({ ...prev, password: undefined }));
              }
            }}
            secureTextEntry={!showPassword}
            placeholder="请输入登录密码"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
            error={errors.password}
            accessory={
              <Pressable
                onPress={() => setShowPassword((value) => !value)}
                hitSlop={8}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.muted}
                />
              </Pressable>
            }
          />

          <View style={styles.formMetaRow}>
            <Pressable
              style={styles.rememberWrap}
              onPress={() => setRemember((value) => !value)}
            >
              <View
                style={[
                  styles.checkbox,
                  remember && styles.checkboxActive,
                ]}
              >
                {remember ? (
                  <Ionicons
                    name="checkmark"
                    size={14}
                    color={colors.primaryForeground}
                  />
                ) : null}
              </View>
              <Text style={styles.rememberText}>记住账号</Text>
            </Pressable>

            <Text style={styles.apiHint} numberOfLines={1}>
              {API_BASE_URL}
            </Text>
          </View>

          {errors.form ? <Text style={styles.formError}>{errors.form}</Text> : null}

          <Button
            title="登录 ComfyRemote"
            loading={submitting}
            onPress={onSubmit}
          />
          <Pressable
            onPress={() => navigation.navigate('Register')}
            style={styles.registerLink}
          >
            <Text style={styles.registerLinkText}>没有账号？立即注册</Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function HeroPill({
  icon,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
}) {
  return (
    <View style={styles.heroPill}>
      <Ionicons name={icon} size={14} color={colors.primaryForeground} />
      <Text style={styles.heroPillText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
    gap: spacing.lg,
  },
  brandWrap: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetter: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.primaryForeground,
  },
  brand: {
    ...typography.h1,
    color: colors.foreground,
  },
  subtitle: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
  },
  heroCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  heroEyebrow: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.muted,
    lineHeight: 22,
  },
  heroStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
  },
  heroPillText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  formCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  formTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  formSubtitle: {
    ...typography.body,
    color: colors.muted,
  },
  formMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rememberWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardAlt,
  },
  checkboxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rememberText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  apiHint: {
    ...typography.small,
    color: colors.muted,
    flex: 1,
    textAlign: 'right',
  },
  formError: {
    ...typography.small,
    color: colors.destructive,
    lineHeight: 18,
  },
  registerLink: {
    alignSelf: 'center',
    paddingVertical: spacing.xs,
  },
  registerLinkText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '700',
  },
  successRoot: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  successCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successText: {
    ...typography.h2,
    color: colors.foreground,
  },
});
