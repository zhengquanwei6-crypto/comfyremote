import * as React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeOut,
  LinearTransition,
  runOnJS,
  SlideInUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptics } from '../lib/haptics';
import {
  useToastStore,
  type ToastItem as ToastModel,
  type ToastVariant,
} from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

const VARIANT_BG: Record<ToastVariant, string> = {
  default: colors.cardAlt,
  success: '#052e22',
  error: '#3d0b0b',
};
const VARIANT_BORDER: Record<ToastVariant, string> = {
  default: colors.border,
  success: colors.success,
  error: colors.destructive,
};
const VARIANT_FG: Record<ToastVariant, string> = {
  default: colors.foreground,
  success: '#a7f3d0',
  error: '#fecaca',
};
const VARIANT_HAPTIC: Record<ToastVariant, (() => void) | null> = {
  default: null,
  success: () => haptics.success(),
  error: () => haptics.error(),
};

/**
 * Top-of-viewport toast stack. Each toast slides down with a spring,
 * can be swiped up to dismiss, and the remaining stack re-flows with a
 * layout animation. Variant-specific haptics fire on appear so users
 * get a non-visual confirmation too.
 */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const insets = useSafeAreaInsets();

  if (toasts.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingTop: insets.top + spacing.sm }]}
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
      ))}
    </View>
  );
}

function ToastItem({
  toast: t,
  onDismiss,
}: {
  toast: ToastModel;
  onDismiss: () => void;
}) {
  // Fire the variant haptic exactly once, on mount.
  React.useEffect(() => {
    VARIANT_HAPTIC[t.variant]?.();
  }, [t.variant]);

  // Auto-dismiss progress bar
  const progress = useSharedValue(1);
  React.useEffect(() => {
    if (t.durationMs > 0) {
      progress.value = withTiming(0, {
        duration: t.durationMs,
        easing: Easing.linear,
      });
    }
  }, [t.durationMs, progress]);

  const progressStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  // Swipe-up-to-dismiss: track translateY + fade proportionally. A
  // release past 40px threshold (or > 400px/s velocity) commits.
  const translateY = useSharedValue(0);
  const opacity = useSharedValue(1);

  const pan = Gesture.Pan()
    .activeOffsetY([-6, 999]) // only capture upward drags
    .onUpdate((e) => {
      if (e.translationY < 0) {
        translateY.value = e.translationY;
        opacity.value = Math.max(0, 1 + e.translationY / 80);
      }
    })
    .onEnd((e) => {
      if (e.translationY < -40 || e.velocityY < -400) {
        translateY.value = withTiming(-120, { duration: 180 });
        opacity.value = withTiming(0, { duration: 180 });
        runOnJS(onDismiss)();
      } else {
        translateY.value = withSpring(0, { damping: 16, stiffness: 260 });
        opacity.value = withSpring(1);
      }
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={SlideInUp.springify().damping(16).stiffness(180)}
        exiting={FadeOut.duration(160)}
        layout={LinearTransition.springify().damping(18).stiffness(220)}
        style={animatedStyle}
      >
        <Pressable
          onPress={onDismiss}
          style={[
            styles.toast,
            {
              backgroundColor: VARIANT_BG[t.variant],
              borderColor: VARIANT_BORDER[t.variant],
            },
          ]}
        >
          <Text style={[styles.title, { color: VARIANT_FG[t.variant] }]}>
            {t.title}
          </Text>
          {t.description ? (
            <Text
              style={[styles.desc, { color: VARIANT_FG[t.variant] }]}
              numberOfLines={3}
            >
              {t.description}
            </Text>
          ) : null}
          <Animated.View
            style={[
              styles.progressBar,
              { backgroundColor: VARIANT_BORDER[t.variant] },
              progressStyle,
            ]}
          />
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    zIndex: 100,
  },
  toast: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 6,
  },
  title: {
    ...typography.body,
    fontWeight: '600',
  },
  desc: {
    ...typography.small,
    marginTop: 2,
    opacity: 0.9,
  },
  progressBar: {
    height: 2,
    borderRadius: 1,
    marginTop: spacing.xs,
    opacity: 0.6,
  },
});
