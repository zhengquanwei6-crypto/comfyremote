import * as React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { colors, spacing, typography } from '../theme';

interface SplashScreenProps {
  onFinish: () => void;
}

/**
 * Branded animated splash screen shown while the auth store hydrates.
 * Sequence: logo scales up with spring → subtitle fades in → whole
 * view fades out, then calls `onFinish` to hand control to the app.
 */
export function SplashScreen({ onFinish }: SplashScreenProps) {
  const logoScale = useSharedValue(0.3);
  const logoOpacity = useSharedValue(0);
  const subtitleOpacity = useSharedValue(0);
  const dotScale = useSharedValue(0);

  React.useEffect(() => {
    // 1. Logo appears with spring
    logoOpacity.value = withTiming(1, { duration: 300 });
    logoScale.value = withSpring(1, {
      mass: 0.8,
      damping: 12,
      stiffness: 120,
    });

    // 2. Subtitle fades in
    subtitleOpacity.value = withDelay(
      400,
      withTiming(1, { duration: 350 }),
    );

    // 3. Pulsing dot
    dotScale.value = withDelay(
      500,
      withSequence(
        withSpring(1, { mass: 0.5, damping: 8, stiffness: 180 }),
        withDelay(
          200,
          withTiming(0.8, { duration: 400, easing: Easing.inOut(Easing.quad) }),
        ),
      ),
    );

    // 4. Signal finish after animation completes
    const timer = setTimeout(() => {
      onFinish();
    }, 1400);

    return () => clearTimeout(timer);
  }, [logoScale, logoOpacity, subtitleOpacity, dotScale, onFinish]);

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.value }],
    opacity: logoOpacity.value,
  }));

  const subtitleStyle = useAnimatedStyle(() => ({
    opacity: subtitleOpacity.value,
  }));

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: dotScale.value }],
    opacity: dotScale.value,
  }));

  return (
    <Animated.View
      exiting={FadeOut.duration(300)}
      style={styles.root}
    >
      <View style={styles.center}>
        <Animated.View style={[styles.logoWrap, logoStyle]}>
          <View style={styles.logoIcon}>
            <Text style={styles.logoLetter}>C</Text>
          </View>
        </Animated.View>

        <Animated.Text style={[styles.brand, logoStyle]}>
          ComfyRemote
        </Animated.Text>

        <Animated.Text style={[styles.subtitle, subtitleStyle]}>
          AI 创作，触手可及
        </Animated.Text>
      </View>

      <Animated.View style={[styles.dotWrap, dotStyle]}>
        <View style={styles.dot} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  center: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoWrap: {
    marginBottom: spacing.md,
  },
  logoIcon: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.4,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 16,
    elevation: 8,
  },
  logoLetter: {
    fontSize: 36,
    fontWeight: '800',
    color: colors.primaryForeground,
    marginTop: -2,
  },
  brand: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.foreground,
    letterSpacing: -0.5,
  },
  subtitle: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  dotWrap: {
    position: 'absolute',
    bottom: 80,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
});
