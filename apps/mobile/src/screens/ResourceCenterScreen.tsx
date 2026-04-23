import type {
  ComfyConfigView,
  ComfyResourcesResponse,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, CardBody, CardHeader, Row } from '../components/Card';
import { TextField } from '../components/TextField';
import type { StackScreenProps } from '../navigation';
import { apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type ResourceTab =
  | 'checkpoints'
  | 'loras'
  | 'vaes'
  | 'controlnets'
  | 'checkpointConfigs';

const RESOURCE_LABEL: Record<ResourceTab, string> = {
  checkpoints: 'Checkpoint',
  loras: 'LoRA',
  vaes: 'VAE',
  controlnets: 'ControlNet',
  checkpointConfigs: '模型配置',
};

export function ResourceCenterScreen(_: StackScreenProps<'ResourceCenter'>) {
  const [tab, setTab] = React.useState<ResourceTab>('checkpoints');
  const [search, setSearch] = React.useState('');

  const configQuery = useQuery({
    queryKey: ['settings', 'comfy'],
    queryFn: () => apiFetch<ComfyConfigView>('/settings/comfy'),
  });

  const resourcesQuery = useQuery({
    queryKey: ['settings', 'comfy-resources'],
    queryFn: () => apiFetch<ComfyResourcesResponse>('/settings/comfy/resources'),
  });

  const resources = resourcesQuery.data;
  const list = React.useMemo(() => {
    const source = resources?.[tab] ?? [];
    const keyword = search.trim().toLowerCase();
    if (!keyword) return source;
    return source.filter((item) => item.toLowerCase().includes(keyword));
  }, [resources, search, tab]);

  async function copyName(value: string) {
    await Clipboard.setStringAsync(value);
    haptics.selection();
    toast.success('资源名已复制');
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              (configQuery.isFetching && !configQuery.isPending) ||
              (resourcesQuery.isFetching && !resourcesQuery.isPending)
            }
            onRefresh={() => {
              configQuery.refetch();
              resourcesQuery.refetch();
            }}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.26)', 'rgba(13, 28, 50, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>资源中心</Text>
          <Text style={styles.heroTitle}>管理当前 ComfyUI 可用资源</Text>
          <Text style={styles.heroDesc}>
            这里展示当前连接到的 ComfyUI 通过 object_info 识别出的模型资源，供工作流表单下拉选择使用。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat
              label="资源来源"
              value={resources?.source === 'object_info' ? 'object_info' : '不可用'}
            />
            <HeroStat label="Checkpoint" value={String(resources?.checkpoints.length ?? 0)} />
            <HeroStat label="LoRA" value={String(resources?.loras.length ?? 0)} />
          </View>
        </LinearGradient>

        <Card>
          <CardHeader title="当前连接" />
          <CardBody>
            <Row
              label="生效地址"
              value={configQuery.data?.effective.baseUrl ?? '未配置'}
            />
            <Row
              label="来源"
              value={configQuery.data ? sourceLabel(configQuery.data.effective.source) : '-'}
            />
            <Row
              label="资源状态"
              value={
                resources?.source === 'object_info'
                  ? '已读取'
                  : resources?.error ?? '暂不可用'
              }
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="资源列表" />
          <CardBody>
            <TextField
              label="搜索资源"
              value={search}
              onChangeText={setSearch}
              placeholder="按名称筛选模型、LoRA、VAE..."
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabRow}
            >
              {(Object.keys(RESOURCE_LABEL) as ResourceTab[]).map((item) => (
                <Pressable
                  key={item}
                  onPress={() => setTab(item)}
                  style={[styles.chip, tab === item && styles.chipActive]}
                >
                  <Text style={[styles.chipText, tab === item && styles.chipTextActive]}>
                    {RESOURCE_LABEL[item]}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.listHeader}>
              <Text style={styles.listTitle}>{RESOURCE_LABEL[tab]}</Text>
              <Text style={styles.listMeta}>{list.length} 项</Text>
            </View>

            {list.length === 0 ? (
              <Text style={styles.emptyText}>
                {resources?.source === 'object_info'
                  ? '当前筛选条件下没有资源。'
                  : '暂时无法读取资源，请先确认 ComfyUI 地址和 object_info 接口是否可用。'}
              </Text>
            ) : (
              list.map((item) => (
                <Pressable
                  key={item}
                  onPress={() => copyName(item)}
                  style={({ pressed }) => [styles.resourceRow, pressed && styles.resourceRowPressed]}
                >
                  <View style={styles.resourceIcon}>
                    <Ionicons name="cube-outline" size={16} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resourceName}>{item}</Text>
                    <Text style={styles.resourceHint}>点击即可复制到剪贴板</Text>
                  </View>
                  <Ionicons name="copy-outline" size={16} color={colors.muted} />
                </Pressable>
              ))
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

function sourceLabel(source: ComfyConfigView['effective']['source']) {
  if (source === 'user') return '用户覆盖';
  if (source === 'system') return '系统默认';
  return '环境变量';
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
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  tabRow: {
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  chipTextActive: {
    color: colors.primaryForeground,
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  listTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  listMeta: {
    ...typography.small,
    color: colors.muted,
  },
  emptyText: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  resourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  resourceRowPressed: {
    opacity: 0.82,
  },
  resourceIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  resourceName: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
  resourceHint: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
});
