import type { Asset } from '@comfyremote/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  const [savingAll, setSavingAll] = React.useState(false);
  const [sharing, setSharing] = React.useState(false);
  const [saveAllProgress, setSaveAllProgress] = React.useState('');
  const queryClient = useQueryClient();

  React.useEffect(() => {
    if (!open) return;
    setIndex(initialIndex);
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
      if (asset.isDeleted) throw new Error('这张图片已经被删除。');
      if (!asset.downloadUrl) throw new Error('当前图片没有可用下载地址。');

      const localPath = `${FileSystem.cacheDirectory}${suggestFilename(asset)}`;
      const dl = await FileSystem.downloadAsync(asset.downloadUrl, localPath);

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
    } catch (err) {
      toast.error('下载失败', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function shareCurrent() {
    if (!currentAssetId) return;
    setSharing(true);
    try {
      const asset = await queryClient.fetchQuery<Asset>({
        queryKey: ['asset', currentAssetId],
        queryFn: () => apiFetch<Asset>(`/assets/${currentAssetId}`),
      });
      if (asset.isDeleted) throw new Error('这张图片已经被删除。');
      const localUri = await downloadAssetToCache(asset);
      const shareAvailable = await Sharing.isAvailableAsync();
      if (!shareAvailable) throw new Error('系统分享不可用');
      await Sharing.shareAsync(localUri, {
        mimeType: asset.mimeType,
        dialogTitle: '分享生成图片',
        UTI: asset.mimeType === 'image/png' ? 'public.png' : 'public.jpeg',
      });
    } catch (err) {
      toast.error('分享失败', (err as Error).message);
    } finally {
      setSharing(false);
    }
  }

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
        // 相册归类失败时，文件本身已经保存成功。
      }
      return true;
    } catch {
      return false;
    }
  }

  async function downloadAll() {
    if (assetIds.length === 0) return;
    setSavingAll(true);
    let saved = 0;
    let failed = 0;
    try {
      for (let i = 0; i < assetIds.length; i++) {
        setSaveAllProgress(`${i + 1}/${assetIds.length}`);
        try {
          const asset = await queryClient.fetchQuery<Asset>({
            queryKey: ['asset', assetIds[i]],
            queryFn: () => apiFetch<Asset>(`/assets/${assetIds[i]}`),
          });
          if (asset.isDeleted || !asset.downloadUrl) {
            failed++;
            continue;
          }
          const localPath = `${FileSystem.cacheDirectory}${suggestFilename(asset)}`;
          const dl = await FileSystem.downloadAsync(asset.downloadUrl, localPath);
          const ok = await tryMediaLibrarySave(dl.uri);
          if (ok) {
            saved++;
          } else {
            try {
              const perm = await MediaLibrary.requestPermissionsAsync(true);
              if (perm.granted) {
                await MediaLibrary.createAssetAsync(dl.uri);
                saved++;
              } else {
                failed++;
              }
            } catch {
              failed++;
            }
          }
        } catch {
          failed++;
        }
      }
      if (saved > 0) {
        haptics.success();
        toast.success(`已保存 ${saved} 张图片${failed > 0 ? `，${failed} 张失败` : ''}`);
      } else {
        haptics.error();
        toast.error('批量保存失败');
      }
    } finally {
      setSavingAll(false);
      setSaveAllProgress('');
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
          <Text style={styles.closeIcon}>×</Text>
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
          <View style={styles.footerButtons}>
            <Button
              title={saving ? '保存中…' : '下载到相册'}
              onPress={downloadCurrent}
              loading={saving}
              disabled={!currentAssetId || saving || savingAll || sharing}
            />
            <Button
              title={sharing ? '分享中…' : '分享'}
              variant="secondary"
              onPress={shareCurrent}
              loading={sharing}
              disabled={!currentAssetId || saving || savingAll || sharing}
            />
            {assetIds.length > 1 && (
              <Button
                title={savingAll ? `批量保存 ${saveAllProgress}` : `全部保存 (${assetIds.length})`}
                variant="secondary"
                onPress={downloadAll}
                loading={savingAll}
                disabled={saving || savingAll || sharing}
              />
            )}
          </View>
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

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);
  const dismissY = useSharedValue(0);

  const pinch = Gesture.Pinch()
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
        const dx = (SCREEN_W / 2 - e.x) * (target - 1);
        tx.value = withSpring(dx, { damping: 16, stiffness: 180 });
        savedScale.value = target;
        savedTx.value = dx;
      }
      runOnJS(haptics.selection)();
    });

  const pan = Gesture.Pan()
    .minDistance(5)
    .onUpdate((e) => {
      if (scale.value > 1.05) {
        tx.value = savedTx.value + e.translationX;
        ty.value = savedTy.value + e.translationY;
      } else if (e.translationY > 0) {
        dismissY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (scale.value > 1.05) {
        savedTx.value = tx.value;
        savedTy.value = ty.value;
      } else if (e.translationY > 120 || e.velocityY > 900) {
        dismissY.value = withTiming(SCREEN_W, { duration: 200 });
        runOnJS(onSwipeDismiss)();
      } else {
        dismissY.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    });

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
    opacity: Math.max(0, 1 - Math.abs(dismissY.value) / 400),
  }));

  return (
    <View style={styles.page}>
      {q.isPending ? (
        <ActivityIndicator color={colors.muted} />
      ) : q.isError ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>加载失败</Text>
          <Text style={styles.stateBody}>这张图片暂时无法预览，请稍后再试。</Text>
        </View>
      ) : q.data?.isDeleted || !q.data?.downloadUrl ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>图片已删除</Text>
          <Text style={styles.stateBody}>这张图片已从图库中移除，不能再下载或分享。</Text>
        </View>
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
  if (asset.filename) return asset.filename;
  const fromKey = asset.storageKey.split('/').pop();
  if (fromKey && /\.[a-z0-9]+$/i.test(fromKey)) return fromKey;
  const ext = asset.mimeType.split('/')[1]?.split(';')[0] || 'bin';
  return `${asset.id}.${ext}`;
}

async function downloadAssetToCache(asset: Asset): Promise<string> {
  if (asset.isDeleted) throw new Error('这张图片已经被删除。');
  if (!asset.downloadUrl) throw new Error('当前图片没有可用下载地址。');
  const localPath = `${FileSystem.cacheDirectory}${suggestFilename(asset)}`;
  const dl = await FileSystem.downloadAsync(asset.downloadUrl, localPath);
  return dl.uri;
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
    fontSize: 22,
    lineHeight: 22,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: spacing.sm,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  stateCard: {
    width: SCREEN_W - spacing.xl * 2,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.sm,
    alignItems: 'center',
  },
  stateTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  stateBody: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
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
