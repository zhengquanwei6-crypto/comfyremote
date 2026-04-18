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

interface SkeletonProps {
  /** Width in px or percent string. Defaults to 100%. */
  width?: number | `${number}%`;
  /** Height in px. Defaults to 14 (single-line text). */
  height?: number;
  /** Corner radius. Defaults to `radius.sm`. */
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shimmering placeholder block. A white highlight sweeps left → right
 * across a muted background to signal "content coming". Compose multiple
 * of these to scaffold a list row / card layout while queries load.
 */
export function Skeleton({
  width = '100%',
  height = 14,
  borderRadius = radius.sm,
  style,
}: SkeletonProps) {
  const shimmer = useSharedValue(0);
  React.useEffect(() => {
    shimmer.value = withRepeat(
      withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [shimmer]);

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: `${-100 + shimmer.value * 200}%` as `${number}%` },
    ],
  }));

  return (
    <View
      style={[
        styles.base,
        { width, height, borderRadius },
        style,
      ]}
    >
      <Animated.View style={[styles.shimmer, shimmerStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  shimmer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#ffffff',
    opacity: 0.06,
  },
});
