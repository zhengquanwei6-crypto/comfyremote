import type { Asset } from '@comfyremote/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
// SDK 54 ships a new File/Directory-object API as the default export.
// We still use the legacy entrypoint here because it exposes the simple
// `cacheDirectory` string + `downloadAsync` helpers we need for a
// one-shot "download to cache then share / save" flow.
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import * as React from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';
import { Button } from './Button';

interface OutputViewerProps {
  open: boolean;
  onClose: () => void;
  assetIds: string[];
  initialIndex: number;
}

const { width: SCREEN_W } = Dimensions.get('window');

/**
 * Full-screen swipeable image viewer used for both input previews and
 * output galleries. Built on a horizontal FlatList with `pagingEnabled`
 * so each asset occupies one "page"; swipe left/right pages between
 * them. Tapping the Download button saves the current image to the
 * device's media library (creates a ComfyRemote album on first use).
 */
export function OutputViewer({
  open,
  onClose,
  assetIds,
  initialIndex,
}: OutputViewerProps) {
  const insets = useSafeAreaInsets();
  const listRef = React.useRef<FlatList<string>>(null);
  const [index, setIndex] = React.useState(initialIndex);
  const [saving, setSaving] = React.useState(false);
  const queryClient = useQueryClient();

  // Scroll to the requested page whenever the modal reopens.
  React.useEffect(() => {
    if (!open) return;
    setIndex(initialIndex);
    // Give FlatList a tick to mount before scrolling.
    const t = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: initialIndex,
        animated: false,
      });
    }, 30);
    return () => clearTimeout(t);
  }, [open, initialIndex]);

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
    if (page !== index) setIndex(page);
  };

  const currentAssetId = assetIds[index];

  async function downloadCurrent() {
    if (!currentAssetId) return;
    setSaving(true);
    try {
      const asset = await queryClient.fetchQuery<Asset>({
        queryKey: ['asset', currentAssetId],
        queryFn: () => apiFetch<Asset>(`/assets/${currentAssetId}`),
      });
      if (!asset.downloadUrl) throw new Error('No download URL available');

      // 1) Always download to the app cache first — both branches below
      //    need a local file on disk.
      const localPath = `${FileSystem.cacheDirectory}${
        suggestFilename(asset)
      }`;
      const dl = await FileSystem.downloadAsync(asset.downloadUrl, localPath);

      // 2) Try MediaLibrary first (silent, one-tap save to the system
      //    photo album). This is the nicest UX but in Expo Go SDK 54 on
      //    Android 14 `requestPermissionsAsync` sometimes rejects
      //    unconditionally because of a manifest/granular-media-perm
      //    mismatch. On any failure we fall back to the OS share sheet,
      //    which needs no runtime permission and lets the user pick
      //    "Save to Photos", "Files", or any other target app.
      const savedToAlbum = await tryMediaLibrarySave(dl.uri);
      if (savedToAlbum) {
        toast.success('已保存到相册');
        return;
      }

      const shareAvailable = await Sharing.isAvailableAsync();
      if (!shareAvailable) {
        throw new Error('系统分享不可用');
      }
      await Sharing.shareAsync(dl.uri, {
        mimeType: asset.mimeType,
        dialogTitle: '保存或分享图片',
        UTI: asset.mimeType === 'image/png' ? 'public.png' : 'public.jpeg',
      });
      // We can't know which app the user picked; assume success and
      // silently close. No toast — share sheet closing is the feedback.
    } catch (err) {
      toast.error('下载失败', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /**
   * Attempt a silent "save to system photo album" via expo-media-library.
   * Returns true on success, false if any step fails — callers should
   * fall back to the share sheet instead of surfacing an error.
   */
  async function tryMediaLibrarySave(localUri: string): Promise<boolean> {
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) return false;
      const saved = await MediaLibrary.createAssetAsync(localUri);
      try {
        const album = await MediaLibrary.getAlbumAsync('ComfyRemote');
        if (album) {
          await MediaLibrary.addAssetsToAlbumAsync([saved], album, false);
        } else {
          await MediaLibrary.createAlbumAsync('ComfyRemote', saved, false);
        }
      } catch {
        // Album placement is cosmetic; the asset is already saved.
      }
      return true;
    } catch {
      return false;
    }
  }

  return (
    <Modal
      visible={open}
      onRequestClose={onClose}
      animationType="fade"
      transparent
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <FlatList
          ref={listRef}
          data={assetIds}
          keyExtractor={(id) => id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onMomentumEnd}
          initialScrollIndex={initialIndex}
          getItemLayout={(_, i) => ({
            length: SCREEN_W,
            offset: SCREEN_W * i,
            index: i,
          })}
          renderItem={(info: ListRenderItemInfo<string>) => (
            <ViewerPage assetId={info.item} onSwipeDismiss={onClose} />
          )}
        />

        <Pressable
          onPress={onClose}
          accessibilityLabel="关闭"
          style={[
            styles.closeBtn,
            { top: insets.top + spacing.sm, right: spacing.lg },
          ]}
        >
          <Text style={styles.closeIcon}>✕</Text>
        </Pressable>

        <View
          pointerEvents="box-none"
          style={[
            styles.footer,
            { bottom: insets.bottom + spacing.lg },
          ]}
        >
          {assetIds.length > 1 && (
            <View style={styles.counter}>
              <Text style={styles.counterText}>
                {index + 1} / {assetIds.length}
              </Text>
            </View>
          )}
          <Button
            title={saving ? '保存中…' : '下载到相册'}
            onPress={downloadCurrent}
            loading={saving}
            disabled={!currentAssetId || saving}
          />
        </View>
      </View>
    </Modal>
  );
}

function ViewerPage({
  assetId,
  onSwipeDismiss,
}: {
  assetId: string;
  onSwipeDismiss: () => void;
}) {
  const q = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
  });

  // Per-page zoom + pan state. We track both committed values (scale,
  // translateX/Y) and ephemeral gesture deltas (savedScale, etc.) so
  // multiple consecutive gestures compose naturally.
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const focalX = useSharedValue(0);
  const focalY = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);
  // Dismiss: vertical translation applied to the whole page while the
  // user drags down. Once past threshold on release we call onSwipeDismiss.
  const dismissY = useSharedValue(0);

  // Pinch: scale around the focal point.
  const pinch = Gesture.Pinch()
    .onStart((e) => {
      focalX.value = e.focalX - SCREEN_W / 2;
      focalY.value = e.focalY;
    })
    .onUpdate((e) => {
      const next = Math.max(1, Math.min(savedScale.value * e.scale, 5));
      scale.value = next;
    })
    .onEnd(() => {
      if (scale.value < 1.05) {
        scale.value = withSpring(1, { damping: 18, stiffness: 180 });
        tx.value = withSpring(0);
        ty.value = withSpring(0);
        savedScale.value = 1;
        savedTx.value = 0;
        savedTy.value = 0;
      } else {
        savedScale.value = scale.value;
      }
    });

  // Double-tap: toggle 1x <-> 2.5x with a spring.
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      if (scale.value > 1.1) {
        scale.value = withSpring(1, { damping: 18, stiffness: 200 });
        tx.value = withSpring(0);
        ty.value = withSpring(0);
        savedScale.value = 1;
        savedTx.value = 0;
        savedTy.value = 0;
      } else {
        const target = 2.5;
        scale.value = withSpring(target, { damping: 16, stiffness: 180 });
        // Translate so the tap point stays under the finger as we zoom.
        const dx = (SCREEN_W / 2 - e.x) * (target - 1);
        tx.value = withSpring(dx, { damping: 16, stiffness: 180 });
        savedScale.value = target;
        savedTx.value = dx;
      }
      runOnJS(haptics.selection)();
    });

  // Pan: when zoomed in (>1.05x), drag the image. When at 1x, drag
  // vertically to dismiss — horizontal drags are left to the FlatList
  // for paging, so we gate pan direction on scale.
  const pan = Gesture.Pan()
    .minDistance(5)
    .onUpdate((e) => {
      if (scale.value > 1.05) {
        tx.value = savedTx.value + e.translationX;
        ty.value = savedTy.value + e.translationY;
      } else if (e.translationY > 0) {
        // Only downward swipes when not zoomed.
        dismissY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (scale.value > 1.05) {
        savedTx.value = tx.value;
        savedTy.value = ty.value;
      } else {
        if (e.translationY > 120 || e.velocityY > 900) {
          dismissY.value = withTiming(SCREEN_W, { duration: 200 });
          runOnJS(onSwipeDismiss)();
        } else {
          dismissY.value = withSpring(0, { damping: 20, stiffness: 220 });
        }
      }
    });

  // Combine gestures: pinch runs alongside pan, double-tap is exclusive.
  const composed = Gesture.Exclusive(
    doubleTap,
    Gesture.Simultaneous(pinch, pan),
  );

  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value + dismissY.value },
      { scale: scale.value },
    ],
    // Fade the image as we drag down — pairs with the backdrop fade
    // driven at the parent level.
    opacity: Math.max(0, 1 - Math.abs(dismissY.value) / 400),
  }));

  return (
    <View style={styles.page}>
      {q.isPending || !q.data?.downloadUrl ? (
        <ActivityIndicator color={colors.muted} />
      ) : (
        <GestureDetector gesture={composed}>
          <Animated.View style={[styles.image, imageStyle]}>
            <Image
              source={{ uri: q.data.downloadUrl }}
              style={styles.image}
              resizeMode="contain"
            />
          </Animated.View>
        </GestureDetector>
      )}
    </View>
  );
}

function suggestFilename(asset: Asset): string {
  // Asset has no client-visible filename field; derive one from the
  // storage key (preserves extension) or fall back to id.mime-ext.
  const fromKey = asset.storageKey.split('/').pop();
  if (fromKey && /\.[a-z0-9]+$/i.test(fromKey)) return fromKey;
  const ext = asset.mimeType.split('/')[1]?.split(';')[0] || 'bin';
  return `${asset.id}.${ext}`;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
  },
  page: {
    width: SCREEN_W,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: SCREEN_W,
    height: '100%',
  },
  closeBtn: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    color: colors.foreground,
    fontSize: 18,
    lineHeight: 18,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: spacing.sm,
  },
  counter: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  counterText: {
    ...typography.small,
    color: colors.foreground,
  },
});
