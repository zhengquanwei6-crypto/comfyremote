import * as React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, radius } from '../theme';

interface ProgressProps {
  /** 0..1 */
  value: number;
  /** Adds a subtle pulsing overlay while the job is actively running. */
  indeterminate?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Thin determinate progress bar. The fill width is driven by a shared
 * value so incremental updates (e.g. 0.30 → 0.55) tween smoothly rather
 * than snapping, which reads as "alive" even during coarse WS events.
 * When `indeterminate` is set a shimmer overlay plays continuously.
 */
export function Progress({ value, indeterminate, style }: ProgressProps) {
  const pct = Math.max(0, Math.min(1, value));

  // Drive fill width via a shared value so setState(0.3) -> setState(0.55)
  // produces a smooth interpolation on the UI thread.
  const width = useSharedValue(pct);
  React.useEffect(() => {
    width.value = withTiming(pct, {
      duration: 450,
      easing: Easing.out(Easing.cubic),
    });
  }, [pct, width]);

  // Shimmer overlay: a highlight sweeps across the filled portion while
  // indeterminate. We drive a 0..1 value and translate the overlay from
  // -100% to 100% of the track width via a percent string.
  const shimmer = useSharedValue(0);
  React.useEffect(() => {
    if (!indeterminate) {
      shimmer.value = 0;
      return;
    }
    shimmer.value = withRepeat(
      withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [indeterminate, shimmer]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${width.value * 100}%`,
  }));

  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: indeterminate ? 0.35 : 0,
    transform: [
      { translateX: `${-100 + shimmer.value * 200}%` as `${number}%` },
    ],
  }));

  return (
    <View style={[styles.track, style]}>
      <Animated.View style={[styles.fill, fillStyle]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.shimmer, shimmerStyle]}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  shimmer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#ffffff',
  },
});
