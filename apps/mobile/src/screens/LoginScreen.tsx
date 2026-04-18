import type { AuthSessionResponse } from '@comfyremote/shared';
import * as React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { ApiError, apiFetch } from '../lib/api-client';
import { API_BASE_URL } from '../lib/config';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { colors, spacing, typography } from '../theme';

/**
 * Email + password login. On success the returned session is stored in
 * the auth store (which persists it to AsyncStorage). The root gate in
 * `App.tsx` observes the auth store and swaps to the authenticated
 * stack automatically — no navigation.navigate() needed.
 *
 * UX: brand + subtitle fade in on mount, inline field errors + a soft
 * horizontal shake on failed submit give immediate visual + haptic
 * feedback without competing with the global toast.
 */
export function LoginScreen() {
  const insets = useSafeAreaInsets();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = React.useState('demo@example.com');
  const [password, setPassword] = React.useState('demopass123');
  const [submitting, setSubmitting] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    email?: string;
    password?: string;
    form?: string;
  }>({});

  // Horizontal shake driven by shared value — we replay the sequence on
  // every failed submit by setting `.value` inside withSequence().
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }],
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
    if (!email) fieldErrors.email = '请输入邮箱';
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
      haptics.success();
      await setSession(res);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      setErrors({ form: msg });
      runShake();
      haptics.error();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}
    >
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
        <Animated.View entering={FadeInUp.duration(420).springify().damping(16)}>
          <Text style={styles.brand}>ComfyRemote</Text>
          <Text style={styles.subtitle}>登录你的账户</Text>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(120).duration(380).springify()}
          style={[styles.form, shakeStyle]}
        >
          <TextField
            label="邮箱"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="you@example.com"
            returnKeyType="next"
            error={errors.email}
          />

          <TextField
            label="密码"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              if (errors.password)
                setErrors((p) => ({ ...p, password: undefined }));
            }}
            secureTextEntry
            placeholder="••••••••"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
            error={errors.password}
          />

          {errors.form ? (
            <Animated.Text
              entering={FadeInDown.duration(180)}
              style={styles.formError}
            >
              {errors.form}
            </Animated.Text>
          ) : null}

          <Button
            title="登录"
            onPress={onSubmit}
            loading={submitting}
            disabled={submitting}
            haptic="medium"
            style={styles.submit}
          />
        </Animated.View>

        <Text style={styles.endpoint}>API: {API_BASE_URL}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  brand: {
    ...typography.h1,
    color: colors.foreground,
  },
  subtitle: {
    ...typography.body,
    color: colors.muted,
    marginBottom: spacing.xl,
  },
  form: {
    gap: spacing.md,
  },
  formError: {
    ...typography.small,
    color: colors.destructive,
    backgroundColor: colors.destructiveBg,
    borderRadius: 8,
    padding: spacing.sm,
    textAlign: 'center',
  },
  submit: {
    marginTop: spacing.sm,
  },
  endpoint: {
    ...typography.small,
    color: colors.muted,
    marginTop: spacing.xl,
    fontFamily: 'Courier',
    textAlign: 'center',
  },
});
