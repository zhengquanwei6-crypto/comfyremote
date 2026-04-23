import type { CheckUpdateResponse } from '@comfyremote/shared';
import Constants from 'expo-constants';
import * as React from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { API_BASE_URL } from '../lib/config';
import { colors, radius, spacing, typography } from '../theme';

const UPDATE_CHANNEL_ID =
  Constants.expoConfig?.extra?.releaseChannelId ??
  process.env.EXPO_PUBLIC_RELEASE_CHANNEL_ID;

function getCurrentVersion(): string {
  return Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? '0.0.0';
}

export function ForceUpdateModal() {
  const [update, setUpdate] = React.useState<CheckUpdateResponse | null>(null);
  const [dismissedVersion, setDismissedVersion] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const url = new URL(`${API_BASE_URL}/public/releases/check-update`);
        url.searchParams.set('platform', 'ANDROID');
        url.searchParams.set('currentVersion', getCurrentVersion());
        if (UPDATE_CHANNEL_ID) {
          url.searchParams.set('channelId', String(UPDATE_CHANNEL_ID));
        }

        const res = await fetch(url.toString());
        if (!res.ok) return;
        const json = await res.json();
        const data = (json?.data ?? json) as CheckUpdateResponse | null;
        if (!cancelled && data?.hasUpdate) setUpdate(data);
      } catch {
        // Update checks are best-effort unless the API explicitly returns a forced update.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const latestVersion = update?.latestVersion ?? null;
  const visible = Boolean(
    update?.hasUpdate &&
      latestVersion &&
      (update.isForced || dismissedVersion !== latestVersion),
  );

  if (!visible || !update) return null;

  const currentVersion = getCurrentVersion();
  const canDismiss = !update.isForced;

  function openDownload() {
    if (update?.downloadUrl) {
      Linking.openURL(update.downloadUrl);
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (canDismiss && latestVersion) setDismissedVersion(latestVersion);
      }}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {update.isForced ? '必须更新' : '发现新版本'}
            </Text>
          </View>
          <Text style={styles.title}>{update.title ?? `ComfyRemote ${latestVersion}`}</Text>
          <Text style={styles.body}>
            当前版本 {currentVersion}，最新版本 {latestVersion}。
          </Text>
          <Text style={styles.body}>
            如果系统提示无法覆盖安装，请先卸载旧的内测包，再安装此版本。
          </Text>
          {update.changelog ? (
            <ScrollView style={styles.changelog} contentContainerStyle={styles.changelogInner}>
              <Text style={styles.changelogText}>{update.changelog}</Text>
            </ScrollView>
          ) : null}
          <Pressable
            onPress={openDownload}
            disabled={!update.downloadUrl}
            style={({ pressed }) => [
              styles.button,
              pressed && styles.buttonPressed,
              !update.downloadUrl && styles.buttonDisabled,
            ]}
          >
            <Text style={styles.buttonText}>
              {update.downloadUrl ? '下载 APK 更新' : '暂无下载文件'}
            </Text>
          </Pressable>
          {canDismiss ? (
            <Pressable
              onPress={() => latestVersion && setDismissedVersion(latestVersion)}
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.secondaryButtonText}>稍后再说</Text>
            </Pressable>
          ) : (
            <Text style={styles.hint}>
              这是强制更新版本。更新完成后重新打开 App 即可继续使用。
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.warningBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.warning,
  },
  badgeText: {
    ...typography.small,
    color: colors.warning,
    fontWeight: '700',
  },
  title: {
    ...typography.h2,
    color: colors.foreground,
  },
  body: {
    ...typography.body,
    color: colors.muted,
    lineHeight: 22,
  },
  changelog: {
    maxHeight: 180,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  changelogInner: {
    padding: spacing.md,
  },
  changelogText: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  button: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonText: {
    ...typography.body,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  secondaryButton: {
    width: '100%',
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  secondaryButtonText: {
    ...typography.body,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  hint: {
    ...typography.small,
    color: colors.muted,
    textAlign: 'center',
  },
});
