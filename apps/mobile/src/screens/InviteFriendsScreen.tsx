import type { InviteOverview } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as React from 'react';
import {
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import type { StackScreenProps } from '../navigation';
import { apiFetch } from '../lib/api-client';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

export function InviteFriendsScreen(_: StackScreenProps<'InviteFriends'>) {
  const inviteQuery = useQuery({
    queryKey: ['invites', 'mobile', 'me'],
    queryFn: () => apiFetch<InviteOverview>('/invites/me'),
  });

  const overview = inviteQuery.data;

  async function copyInvite() {
    if (!overview) return;
    await Clipboard.setStringAsync(overview.inviteUrl);
    toast.success('已复制邀请链接');
  }

  async function shareInvite() {
    if (!overview) return;
    await Share.share({
      message: `我正在使用 ComfyRemote 管理 ComfyUI 工作流，邀请码：${overview.inviteCode}\n${overview.inviteUrl}`,
      url: overview.inviteUrl,
    }).catch(() => copyInvite());
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={inviteQuery.isFetching && !inviteQuery.isPending}
            onRefresh={() => inviteQuery.refetch()}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.30)', 'rgba(16, 28, 49, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>邀请好友</Text>
          <Text style={styles.heroTitle}>分享 ComfyRemote 内测入口</Text>
          <Text style={styles.heroDesc}>
            好友通过你的邀请码注册后会记录到邀请关系里，后续可以用于内测资格、返利或运营统计。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat label="累计邀请" value={String(overview?.totalReferrals ?? 0)} />
            <HeroStat label="付费转化" value={String(overview?.paidReferrals ?? 0)} />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="我的邀请码" />
          <CardBody>
            {inviteQuery.isPending ? (
              <Text style={styles.hint}>正在生成邀请信息...</Text>
            ) : overview ? (
              <>
                <View style={styles.codeBox}>
                  <Ionicons name="ticket-outline" size={22} color={colors.primary} />
                  <Text style={styles.codeText}>{overview.inviteCode}</Text>
                </View>
                <Text style={styles.linkText}>{overview.inviteUrl}</Text>
                <View style={styles.actions}>
                  <Button
                    title="复制链接"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={copyInvite}
                  />
                  <Button
                    title="分享好友"
                    style={{ flex: 1 }}
                    onPress={shareInvite}
                  />
                </View>
              </>
            ) : (
              <EmptyState
                icon="i"
                title="无法加载邀请信息"
                description="下拉刷新后再试。"
              />
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="最近邀请" />
          <CardBody>
            {overview?.recentReferrals.length ? (
              overview.recentReferrals.map((item) => (
                <View key={item.id} style={styles.referralCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.referralName}>
                      {item.inviteeDisplayName ?? item.inviteeEmail ?? item.inviteeId}
                    </Text>
                    <Text style={styles.referralMeta}>
                      {new Date(item.createdAt).toLocaleString()}
                    </Text>
                  </View>
                  <View style={styles.planBadge}>
                    <Text style={styles.planBadgeText}>
                      {item.inviteePlanTier === 'PRO_INTERNAL' ? '已付费' : '免费'}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <EmptyState
                icon="i"
                title="还没有邀请记录"
                description="复制链接或直接分享给好友，注册成功后会显示在这里。"
              />
            )}
          </CardBody>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.heroStat}>
      <Text style={styles.heroStatValue}>{value}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  eyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  heroStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  heroStatValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  hint: {
    ...typography.small,
    color: colors.muted,
  },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  codeText: {
    ...typography.h2,
    color: colors.foreground,
    letterSpacing: 1,
  },
  linkText: {
    ...typography.small,
    color: colors.primary,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  referralCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  referralName: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  referralMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  planBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  planBadgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
});
