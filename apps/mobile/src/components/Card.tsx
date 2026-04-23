import * as React from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { colors, radius, spacing, typography } from '../theme';

interface CardProps {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  /**
   * Stagger offset in ms �� pass the card's index in a list to get a
   * gentle cascade effect (e.g. `delay={i * 60}`). Defaults to 0.
   */
  delay?: number;
  /** Disable the entry animation for cards rendered inside an already-
   *  animated container (e.g. a FlatList row that manages its own fade). */
  animated?: boolean;
}

/**
 * Animated container used throughout the app. Cards fade + lift in on
 * mount, which gives list scrolls and screen transitions a polished
 * "settle" feel without any per-screen wiring.
 */
export function Card({ style, children, delay = 0, animated = true }: CardProps) {
  if (!animated) {
    return <View style={[styles.card, style]}>{children}</View>;
  }
  return (
    <Animated.View
      entering={FadeInDown.delay(delay).duration(280).springify().damping(18)}
      style={[styles.card, style]}
    >
      {children}
    </Animated.View>
  );
}

export function CardHeader({
  title,
  right,
  style,
}: {
  title: string;
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.header, style]}>
      <Text style={[styles.title as TextStyle]} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function CardBody({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return <View style={[styles.body, style]}>{children}</View>;
}

/**
 * Two-column "label ? value" row used across detail screens.
 */
export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    ...typography.h3,
    color: colors.foreground,
    flexShrink: 1,
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
  },
  rowLabel: {
    ...typography.body,
    color: colors.muted,
  },
  rowValue: {
    ...typography.small,
    color: colors.foreground,
    fontFamily: 'Courier',
    maxWidth: '65%',
    textAlign: 'right',
  },
});
