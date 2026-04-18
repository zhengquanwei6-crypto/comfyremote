import type { JobStatus } from '@comfyremote/shared';
import * as React from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, radius, spacing, typography } from '../theme';

interface Palette {
  bg: string;
  fg: string;
}

const PALETTE: Record<JobStatus, Palette> = {
  QUEUED: { bg: colors.cardAlt, fg: colors.mutedStrong },
  RUNNING: { bg: colors.warningBg, fg: colors.warning },
  SUCCEEDED: { bg: colors.successBg, fg: colors.success },
  FAILED: { bg: colors.destructiveBg, fg: colors.destructive },
  CANCELLED: { bg: colors.cardAlt, fg: colors.muted },
};

/**
 * Status pill with cross-fade transitions when the job status changes
 * and a subtle breathing pulse while RUNNING. The pulse plays on the UI
 * thread so it survives JS-side re-renders without jank.
 */
export function StatusBadge({ status }: { status: JobStatus }) {
  const p = PALETTE[status];
  const pulse = useSharedValue(1);

  React.useEffect(() => {
    if (status === 'RUNNING') {
      pulse.value = withRepeat(
        withTiming(0.7, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        -1,
        true,
      );
    } else {
      pulse.value = withTiming(1, { duration: 200 });
    }
  }, [status, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      // Key forces a fresh entering animation when the status label
      // changes, giving a clean crossfade rather than an abrupt swap.
      key={status}
      entering={FadeIn.duration(220)}
      layout={LinearTransition.duration(220)}
      style={[styles.badge, { backgroundColor: p.bg }, pulseStyle]}
    >
      <Text style={[styles.text, { color: p.fg }]}>{status}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  text: {
    ...typography.small,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
});
