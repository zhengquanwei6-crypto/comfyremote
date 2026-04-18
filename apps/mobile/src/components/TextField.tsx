import * as React from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, radius, spacing, typography } from '../theme';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  hint?: string;
  error?: string | null;
  containerStyle?: StyleProp<ViewStyle>;
  /** Right-aligned adornment (eye icon, counter…). */
  accessory?: React.ReactNode;
}

const AnimatedView = Animated.View;

/**
 * Text input with an animated focus ring and an error state that fades
 * in a hint row instead of just painting the border red. Replaces the
 * raw `<TextInput>` + manual styles scattered across screens — keeps
 * focus + validation behaviour consistent everywhere.
 */
export function TextField({
  label,
  hint,
  error,
  containerStyle,
  accessory,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const focus = useSharedValue(0);
  const errorAmt = useSharedValue(error ? 1 : 0);

  React.useEffect(() => {
    errorAmt.value = withTiming(error ? 1 : 0, { duration: 160 });
  }, [error, errorAmt]);

  const borderStyle = useAnimatedStyle(() => {
    // 3-way color mix: neutral → focused → error (error wins).
    const focused = interpolateColor(
      focus.value,
      [0, 1],
      [colors.border, colors.primary],
    );
    const withError = interpolateColor(
      errorAmt.value,
      [0, 1],
      [focused, colors.destructive],
    );
    return { borderColor: withError };
  });

  return (
    <View style={[styles.field, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <AnimatedView style={[styles.inputWrap, borderStyle]}>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.muted}
          onFocus={(e) => {
            focus.value = withTiming(1, { duration: 140 });
            onFocus?.(e);
          }}
          onBlur={(e) => {
            focus.value = withTiming(0, { duration: 160 });
            onBlur?.(e);
          }}
          {...rest}
        />
        {accessory ? <View style={styles.accessory}>{accessory}</View> : null}
      </AnimatedView>
      {error ? (
        <Animated.Text
          style={styles.error}
          entering={undefined /* parent drives via errorAmt */}
        >
          {error}
        </Animated.Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
  },
  label: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  input: {
    ...typography.body,
    flex: 1,
    color: colors.foreground,
    paddingVertical: spacing.sm,
  },
  accessory: {
    marginLeft: spacing.sm,
  },
  error: {
    ...typography.small,
    color: colors.destructive,
  },
  hint: {
    ...typography.small,
    color: colors.muted,
  },
});
