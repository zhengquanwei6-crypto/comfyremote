import * as React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { haptics } from '../lib/haptics';
import { colors, radius, spacing, typography } from '../theme';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost';
type Size = 'sm' | 'md';

export interface ButtonProps
  extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Override the haptic pattern fired on press. Set to null to silence. */
  haptic?: 'selection' | 'light' | 'medium' | 'heavy' | null;
}

const VARIANT_BG: Record<Variant, string> = {
  primary: colors.primary,
  secondary: colors.cardAlt,
  destructive: colors.destructive,
  ghost: 'transparent',
};

const VARIANT_FG: Record<Variant, string> = {
  primary: colors.primaryForeground,
  secondary: colors.foreground,
  destructive: colors.primaryForeground,
  ghost: colors.mutedStrong,
};

const DEFAULT_HAPTIC: Record<Variant, 'selection' | 'light' | 'medium' | 'heavy'> = {
  primary: 'light',
  secondary: 'selection',
  destructive: 'medium',
  ghost: 'selection',
};

/**
 * Primary tap target with spring press-in animation and a per-variant
 * haptic tick. The scale + opacity animation runs on the UI thread via
 * Reanimated so it never blocks even during heavy re-renders.
 */
export function Button({
  title,
  variant = 'primary',
  size = 'md',
  loading,
  disabled,
  leftIcon,
  rightIcon,
  style,
  haptic,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const bg = VARIANT_BG[variant];
  const fg = VARIANT_FG[variant];
  const height = size === 'sm' ? 36 : 44;

  const scale = useSharedValue(1);
  const pressOpacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: pressOpacity.value,
  }));

  const handlePressIn = (e: GestureResponderEvent) => {
    scale.value = withSpring(0.96, { mass: 0.5, damping: 14, stiffness: 260 });
    pressOpacity.value = withTiming(0.9, { duration: 80 });
    onPressIn?.(e);
  };
  const handlePressOut = (e: GestureResponderEvent) => {
    scale.value = withSpring(1, { mass: 0.5, damping: 12, stiffness: 220 });
    pressOpacity.value = withTiming(1, { duration: 120 });
    onPressOut?.(e);
  };
  const handlePress = (e: GestureResponderEvent) => {
    const pattern = haptic === undefined ? DEFAULT_HAPTIC[variant] : haptic;
    if (pattern) haptics[pattern]();
    onPress?.(e);
  };

  return (
    <Animated.View style={[animatedStyle, { opacity: isDisabled ? 0.5 : 1 }]}>
      <Pressable
        accessibilityRole="button"
        disabled={isDisabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        style={[
          styles.base,
          {
            backgroundColor: bg,
            height,
            borderColor: variant === 'ghost' ? colors.border : 'transparent',
            borderWidth: variant === 'ghost' ? StyleSheet.hairlineWidth : 0,
          },
          style,
        ]}
        {...rest}
      >
        {loading ? (
          <ActivityIndicator size="small" color={fg} />
        ) : (
          <View style={styles.row}>
            {leftIcon ? <View style={styles.icon}>{leftIcon}</View> : null}
            <Text style={[styles.label, { color: fg } as TextStyle]}>{title}</Text>
            {rightIcon ? <View style={styles.icon}>{rightIcon}</View> : null}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typography.body,
    fontWeight: '600',
  },
});
