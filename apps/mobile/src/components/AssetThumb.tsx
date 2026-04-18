import type { Asset } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { apiFetch } from '../lib/api-client';
import { colors, radius } from '../theme';

interface AssetThumbProps {
  assetId: string;
  onPress?: () => void;
  /** Width = height, in pixels. Defaults to a responsive 1/3 column. */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Square thumbnail that resolves an asset's presigned download URL on
 * first render and caches it via react-query. Shared by both the
 * Inputs and Outputs grids on the job detail screen.
 */
export function AssetThumb({ assetId, onPress, size, style }: AssetThumbProps) {
  const q = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
  });

  const Root: React.ElementType = onPress ? Pressable : View;
  const rootProps = onPress ? { onPress } : {};

  const s = size ? { width: size, height: size } : null;

  return (
    <Root
      {...(rootProps as Record<string, unknown>)}
      style={[styles.container, s, style]}
    >
      {q.isPending ? (
        <ActivityIndicator size="small" color={colors.muted} />
      ) : q.isError || !q.data?.downloadUrl ? (
        <View style={styles.missing} />
      ) : (
        <Image
          source={{ uri: q.data.downloadUrl }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      )}
    </Root>
  );
}

const styles = StyleSheet.create({
  container: {
    aspectRatio: 1,
    width: '100%',
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  missing: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.cardAlt,
  },
});
