import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptics } from '../lib/haptics';
import { colors, radius } from '../theme';

interface TabConfig {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconFocused: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
}

const TAB_CONFIG: Record<string, TabConfig> = {
  Workflows: { icon: 'grid-outline', iconFocused: 'grid', label: '工作流' },
  Jobs: { icon: 'list-outline', iconFocused: 'list', label: '任务' },
  Gallery: { icon: 'images-outline', iconFocused: 'images', label: '图库' },
  Settings: { icon: 'person-outline', iconFocused: 'person', label: '我的' },
};

export function AnimatedTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          paddingBottom: Math.max(
            insets.bottom,
            Platform.OS === 'android' ? 8 : 0,
          ),
        },
      ]}
    >
      <LinearGradient
        colors={['rgba(91, 124, 255, 0.24)', 'rgba(91, 124, 255, 0)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.glow}
      />

      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const config = TAB_CONFIG[route.name];
        if (!config) return null;

        return (
          <AnimatedTab
            key={route.key}
            config={config}
            isFocused={isFocused}
            onPress={() => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            }}
            onLongPress={() => {
              navigation.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            }}
          />
        );
      })}
    </View>
  );
}

function AnimatedTab({
  config,
  isFocused,
  onPress,
  onLongPress,
}: {
  config: TabConfig;
  isFocused: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const scale = useSharedValue(1);
  const dotWidth = useSharedValue(isFocused ? 18 : 0);

  React.useEffect(() => {
    if (isFocused) {
      scale.value = withSpring(1.12, {
        mass: 0.45,
        damping: 9,
        stiffness: 220,
      });
      dotWidth.value = withSpring(18, {
        mass: 0.5,
        damping: 12,
        stiffness: 180,
      });
    } else {
      scale.value = withSpring(1, {
        mass: 0.45,
        damping: 10,
        stiffness: 220,
      });
      dotWidth.value = withSpring(0, {
        mass: 0.5,
        damping: 12,
        stiffness: 180,
      });
    }
  }, [dotWidth, isFocused, scale]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const dotStyle = useAnimatedStyle(() => ({
    width: dotWidth.value,
    opacity: dotWidth.value > 0 ? 1 : 0,
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      onLongPress={onLongPress}
      style={styles.tab}
    >
      <Animated.View style={[styles.iconWrap, iconStyle]}>
        <Ionicons
          name={isFocused ? config.iconFocused : config.icon}
          size={20}
          color={isFocused ? colors.primaryForeground : colors.muted}
        />
      </Animated.View>
      <Text style={[styles.label, isFocused && styles.labelActive]}>
        {config.label}
      </Text>
      <Animated.View style={[styles.dot, dotStyle]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: 'rgba(8, 17, 31, 0.98)',
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    position: 'relative',
  },
  glow: {
    ...StyleSheet.absoluteFillObject,
    height: 30,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  labelActive: {
    color: colors.primaryForeground,
  },
  dot: {
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.primary,
    marginTop: 1,
  },
});
