import type {
  DiagnoseJobErrorResponse,
  JobDetail,
  ServerEvent,
  JobStatus,
} from '@comfyremote/shared';
import { TERMINAL_JOB_STATUSES, WS_TOPICS } from '@comfyremote/shared';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AssetThumb } from '../components/AssetThumb';
import { Button } from '../components/Button';
import { Card, CardBody, CardHeader, Row } from '../components/Card';
import { OutputViewer } from '../components/OutputViewer';
import { Progress } from '../components/Progress';
import { StatusBadge } from '../components/StatusBadge';
import { ApiError, apiFetch } from '../lib/api-client';
import { formatAiReason } from '../lib/ai-utils';
import { formatDateTime } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { WsClient } from '../lib/ws-client';
import { colors, radius, spacing, typography } from '../theme';
import type { StackScreenProps } from '../navigation';

/**
 * Detail view mirroring the Web job detail page:
 *  - live progress while QUEUED / RUNNING (via WS + 3 s poll fallback)
 *  - Cancel button while non-terminal
 *  - Resubmit button for terminal (non-cancelled) jobs
 *  - Input / Output thumbnail grids (tap to open fullscreen viewer)
 *  - Submitted parameters card
 */
export function JobDetailScreen({
  route,
  navigation,
}: StackScreenProps<'JobDetail'>) {
  const { jobId } = route.params;
  const queryClient = useQueryClient();
  const token = useAuthStore((s) => s.accessToken);

  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => apiFetch<JobDetail>(`/jobs/${jobId}`),
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (!status) return 3_000;
      if (TERMINAL_JOB_STATUSES.includes(status)) return false;
      return 3_000;
    },
  });

  // WebSocket subscription: push-driven refresh while the job is live.
  React.useEffect(() => {
    if (!token) return;
    const client = new WsClient(token);
    client.start();
    const unsub = client.on((ev: ServerEvent) => {
      if (!('jobId' in ev) || ev.jobId !== jobId) return;
      queryClient.invalidateQueries({ queryKey: ['job', jobId] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    });
    const sub = client.subscribe(WS_TOPICS.JOB(jobId));
    return () => {
      unsub();
      sub.close();
      client.stop();
    };
  }, [token, jobId, queryClient]);

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiFetch<JobDetail>(`/jobs/${jobId}/cancel`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: (job) => {
      queryClient.setQueryData(['job', jobId], job);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      toast.success('已取消');
    },
    onError: (err: unknown) => {
      toast.error(
        '取消失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  // Viewer state
  const [viewerOpen, setViewerOpen] = React.useState(false);
  const [viewerAssets, setViewerAssets] = React.useState<string[]>([]);
  const [viewerIndex, setViewerIndex] = React.useState(0);

  const job = jobQuery.data;
  const diagnosisQuery = useQuery({
    queryKey: ['job-error-diagnosis', job?.id, job?.error],
    enabled: Boolean(job?.error),
    queryFn: () =>
      apiFetch<DiagnoseJobErrorResponse>('/ai/diagnose-job-error', {
        method: 'POST',
        body: { error: job?.error ?? '' },
      }),
  });

  // Haptic chime on terminal transitions. We remember the previous
  // status across renders so we fire exactly once when e.g.
  // RUNNING -> SUCCEEDED arrives via WS/poll, not on every refetch.
  const prevStatus = React.useRef<JobStatus | null>(null);
  const successBannerTimer = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [showSuccessBanner, setShowSuccessBanner] = React.useState(false);
  React.useEffect(() => {
    const status = job?.status;
    if (!status) return;
    const prev = prevStatus.current;
    if (prev && prev !== status) {
      if (status === 'SUCCEEDED') {
        haptics.success();
        setShowSuccessBanner(true);
        if (successBannerTimer.current) {
          clearTimeout(successBannerTimer.current);
        }
        successBannerTimer.current = setTimeout(
          () => setShowSuccessBanner(false),
          3000,
        );
      } else if (status === 'FAILED') haptics.error();
      else if (status === 'CANCELLED') haptics.warning();
    }
    prevStatus.current = status;
  }, [job?.status]);
  React.useEffect(() => {
    return () => {
      if (successBannerTimer.current) {
        clearTimeout(successBannerTimer.current);
      }
    };
  }, []);

  const isTerminal = job ? TERMINAL_JOB_STATUSES.includes(job.status) : false;
  const canCancel = Boolean(job && !isTerminal && !cancelMutation.isPending);
  const canResubmit = Boolean(
    job && job.status !== 'CANCELLED' && isTerminal,
  );

  function confirmCancel() {
    Alert.alert('取消任务', '确定要取消这个任务吗？', [
      { text: '暂不', style: 'cancel' },
      {
        text: '取消任务',
        style: 'destructive',
        onPress: () => cancelMutation.mutate(),
      },
    ]);
  }

  const paramEntries = React.useMemo(() => {
    if (!job) return [];
    return Object.entries(job.params ?? {}).filter(
      ([, v]) => v !== null && v !== '',
    );
  }, [job]);

  const outputItems = React.useMemo(() => {
    if (!job) return [];
    if (job.outputItems?.length) return job.outputItems;
    return job.outputAssetIds.map((assetId, index) => ({
      assetId,
      outputIndex: index,
      batchIndex: index,
      nodeId: null,
    }));
  }, [job]);

  function openOutputs(startIndex = 0) {
    if (!outputItems.length) return;
    haptics.light();
    setViewerAssets(outputItems.map((item) => item.assetId));
    setViewerIndex(startIndex);
    setViewerOpen(true);
  }

  async function copyJobId() {
    await Clipboard.setStringAsync(jobId);
    haptics.selection();
    toast.success('任务 ID 已复制');
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {jobQuery.isPending && (
          <Text style={styles.loading}>加载中…</Text>
        )}
        {jobQuery.isError && (
          <Text style={styles.error}>无法加载任务。</Text>
        )}

        {job && (
          <>
            {showSuccessBanner && (
              <Animated.View
                entering={FadeIn.duration(300).springify()}
                style={styles.successBanner}
              >
                <Text style={styles.successBannerText}>任务完成</Text>
              </Animated.View>
            )}

            <LinearGradient
              colors={['rgba(91, 124, 255, 0.26)', 'rgba(13, 28, 50, 0.96)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.hero}
            >
              <View style={styles.heroTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroLabel}>运行状态</Text>
                  <Text style={styles.heroTitle}>{statusCopy(job.status)}</Text>
                  <Pressable onPress={copyJobId} style={styles.idPill}>
                    <Text style={styles.idPillText}>#{shortId(job.id)}</Text>
                  </Pressable>
                </View>
                <View style={styles.heroStatusWrap}>
                  <StatusBadge status={job.status} />
                </View>
              </View>

              <View style={styles.heroProgress}>
                <View style={styles.progressHeader}>
                  <Text style={styles.progressLabel}>
                    {isTerminal ? '最终进度' : job.status === 'QUEUED' ? '排队等待中' : '正在运行'}
                  </Text>
                  <Text style={styles.progressPct}>
                    {Math.round(job.progress * 100)}%
                  </Text>
                </View>
                <Progress
                  value={job.progress}
                  indeterminate={!isTerminal && job.status === 'RUNNING'}
                />
              </View>

              <View style={styles.heroMetrics}>
                <HeroMetric icon="images-outline" label="输出" value={`${outputItems.length} 张`} />
                <HeroMetric icon="albums-outline" label="批次" value={`${job.batchCount}`} />
                <HeroMetric icon="options-outline" label="参数" value={`${paramEntries.length}`} />
              </View>

              {(canCancel || canResubmit || outputItems.length > 0) && (
                <View style={styles.heroActions}>
                  {outputItems.length > 0 ? (
                    <Button title="查看结果" size="sm" onPress={() => openOutputs(0)} />
                  ) : null}
                  {canResubmit ? (
                    <Button
                      title="重新生成"
                      variant="secondary"
                      size="sm"
                      onPress={() =>
                        navigation.navigate('WorkflowDetail', {
                          workflowId: job.workflowTemplateId,
                          fromJobId: job.id,
                        })
                      }
                    />
                  ) : null}
                  {canCancel ? (
                    <Button
                      title="取消"
                      variant="destructive"
                      size="sm"
                      onPress={confirmCancel}
                      loading={cancelMutation.isPending}
                    />
                  ) : null}
                </View>
              )}
            </LinearGradient>

            <ReviewSummaryCard
              job={job}
              outputCount={outputItems.length}
              inputCount={job.inputAssetIds.length}
              paramCount={paramEntries.length}
            />

            {outputItems.length > 0 && (
              <Card delay={40}>
                <CardHeader
                  title={
                    job.batchCount > 1
                      ? `批量输出 (${outputItems.length} 张 / ${job.batchCount} 批)`
                      : `输出结果 (${outputItems.length} 张)`
                  }
                />
                <CardBody>
                  <AssetThumb
                    assetId={outputItems[0].assetId}
                    onPress={() => openOutputs(0)}
                    style={styles.featuredOutput}
                  />
                  {outputItems.length > 1 ? (
                    <View style={styles.grid3}>
                      {outputItems.slice(1).map((item, idx) => (
                        <Animated.View
                          key={item.assetId}
                          entering={FadeIn.delay(100 + idx * 50).duration(260)}
                          style={styles.cell3}
                        >
                          <AssetThumb
                            assetId={item.assetId}
                            onPress={() => openOutputs(idx + 1)}
                          />
                          <Text style={styles.outputCaption}>
                            第 {item.batchIndex + 1} 批
                          </Text>
                        </Animated.View>
                      ))}
                    </View>
                  ) : null}
                </CardBody>
              </Card>
            )}

            <Card delay={80}>
              <CardHeader
                title="任务信息"
                right={<StatusBadge status={job.status} />}
              />
              <CardBody>
                <Row label="版本" value={`v${job.workflowVersion}`} />
                <Row label="创建时间" value={formatDateTime(job.createdAt)} />
                <Row label="开始于" value={formatDateTime(job.startedAt)} />
                <Row label="完成时间" value={formatDateTime(job.completedAt)} />
                {job.comfyPromptId && (
                  <Row label="Comfy ID" value={job.comfyPromptId} />
                )}
                {job.note && (
                  <Row label="备注" value={job.note} />
                )}

                {job.error ? (
                  <ErrorBox
                    message={job.error}
                    diagnosis={diagnosisQuery.data}
                    loadingDiagnosis={diagnosisQuery.isPending}
                  />
                ) : null}
              </CardBody>
            </Card>

            {job.inputAssetIds.length > 0 && (
              <Card delay={60}>
                <CardHeader title="输入" />
                <CardBody>
                  <View style={styles.grid3}>
                    {job.inputAssetIds.map((id, idx) => (
                      <Animated.View
                        key={id}
                        entering={FadeIn.delay(120 + idx * 50).duration(260)}
                        style={styles.cell3}
                      >
                        <AssetThumb
                          assetId={id}
                          onPress={() => {
                            haptics.selection();
                            setViewerAssets([id]);
                            setViewerIndex(0);
                            setViewerOpen(true);
                          }}
                        />
                      </Animated.View>
                    ))}
                  </View>
                </CardBody>
              </Card>
            )}

            {paramEntries.length > 0 && (
              <Card delay={120}>
                <CardHeader title="参数" />
                <CardBody>
                  {paramEntries.map(([k, v]) => (
                    <View key={k} style={styles.paramRow}>
                      <Text style={styles.paramKey}>{k}</Text>
                      <Text style={styles.paramVal} numberOfLines={6}>
                        {renderValue(v)}
                      </Text>
                    </View>
                  ))}
                </CardBody>
              </Card>
            )}

            <OutputViewer
              open={viewerOpen}
              onClose={() => setViewerOpen(false)}
              assetIds={viewerAssets}
              initialIndex={viewerIndex}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroMetric({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
}) {
  return (
    <View style={styles.heroMetric}>
      <Ionicons name={icon} size={16} color={colors.primaryForeground} />
      <Text style={styles.heroMetricValue}>{value}</Text>
      <Text style={styles.heroMetricLabel}>{label}</Text>
    </View>
  );
}

function ReviewSummaryCard({
  job,
  outputCount,
  inputCount,
  paramCount,
}: {
  job: JobDetail;
  outputCount: number;
  inputCount: number;
  paramCount: number;
}) {
  const duration = formatDuration(job.startedAt, job.completedAt ?? job.updatedAt);
  return (
    <Card delay={30}>
      <CardHeader title="复盘概览" />
      <CardBody>
        <View style={styles.summaryGrid}>
          <SummaryMetric label="输出" value={`${outputCount} 张`} />
          <SummaryMetric label="批次数" value={`${job.batchCount}`} />
          <SummaryMetric label="输入" value={`${inputCount} 个`} />
          <SummaryMetric label="参数" value={`${paramCount} 项`} />
        </View>
        <View style={styles.summaryLine}>
          <Text style={styles.summaryLabel}>耗时</Text>
          <Text style={styles.summaryValue}>{duration}</Text>
        </View>
        <View style={styles.summaryLine}>
          <Text style={styles.summaryLabel}>复用</Text>
          <Text style={styles.summaryValue} numberOfLines={2}>
            可通过“重新生成”带回参数，输入图片需要重新选择。
          </Text>
        </View>
      </CardBody>
    </Card>
  );
}

function SummaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryMetric}>
      <Text style={styles.summaryMetricValue}>{value}</Text>
      <Text style={styles.summaryMetricLabel}>{label}</Text>
    </View>
  );
}

/**
 * Pulsing red outline for the job error box. The border fades between
 * 0.3 and 1.0 opacity on a slow loop so it "breathes" without being
 * distracting, and we use scale 1.00→1.02 on entry to grab attention.
 */
function ErrorBox({
  message,
  diagnosis,
  loadingDiagnosis,
}: {
  message: string;
  diagnosis?: DiagnoseJobErrorResponse;
  loadingDiagnosis?: boolean;
}) {
  const pulse = useSharedValue(0.55);
  React.useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
  }, [pulse]);
  const style = useAnimatedStyle(() => ({
    borderColor: colors.destructive,
    shadowOpacity: pulse.value * 0.5,
  }));
  const diagnosisReason = formatAiReason(diagnosis?.reason);
  React.useEffect(() => {
    haptics.warning();
  }, []);
  return (
    <Animated.View
      entering={FadeIn.duration(240)}
      style={[styles.errBox, style]}
    >
      <Text style={styles.errTitle}>错误</Text>
      <Text style={styles.errBody}>{message}</Text>
      {loadingDiagnosis ? (
        <Text style={styles.errHint}>正在分析失败原因...</Text>
      ) : diagnosis ? (
        <View style={styles.diagnosisBox}>
          <View style={styles.diagnosisHeader}>
            <Text style={styles.diagnosisTitle}>
              {diagnosis.available ? 'AI 失败诊断' : '本地失败诊断'}
            </Text>
            <View style={styles.diagnosisBadge}>
              <Text style={styles.diagnosisBadgeText}>
                {diagnosis.available ? 'AI' : 'LOCAL'}
              </Text>
            </View>
          </View>
          <Text style={styles.diagnosisSummary}>{diagnosis.summary}</Text>
          {diagnosis.suggestions.slice(0, 3).map((item) => (
            <Text key={item} style={styles.errHint}>
              - {item}
            </Text>
          ))}
          {diagnosisReason ? (
            <Text style={styles.errHint}>
              AI 已降级为本地诊断：{diagnosisReason}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

function shortId(id: string): string {
  return id.length > 10 ? id.slice(0, 8) : id;
}

function statusCopy(status: JobStatus): string {
  switch (status) {
    case 'QUEUED':
      return '排队中';
    case 'RUNNING':
      return '正在生成';
    case 'SUCCEEDED':
      return '已完成';
    case 'FAILED':
      return '生成失败';
    case 'CANCELLED':
      return '已取消';
    default:
      return status;
  }
}

function renderValue(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return '[unserializable]';
  }
}

function formatDuration(start: string | null, end: string | null): string {
  if (!start || !end) return '未完成';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '未完成';
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`;
  const hours = Math.floor(minutes / 60);
  const minuteRest = minutes % 60;
  return minuteRest > 0 ? `${hours} 小时 ${minuteRest} 分` : `${hours} 小时`;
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
  loading: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
  },
  error: {
    ...typography.body,
    color: colors.destructive,
    textAlign: 'center',
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  heroLabel: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h1,
    color: colors.foreground,
    marginTop: 2,
  },
  idPill: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  idPillText: {
    ...typography.mono,
    color: colors.primaryForeground,
  },
  heroStatusWrap: {
    alignItems: 'flex-end',
  },
  heroProgress: {
    gap: spacing.xs,
  },
  heroMetrics: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroMetric: {
    flex: 1,
    minHeight: 68,
    borderRadius: radius.md,
    padding: spacing.sm,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  heroMetricValue: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
    marginTop: 8,
  },
  heroMetricLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  featuredOutput: {
    aspectRatio: 1,
    width: '100%',
    borderRadius: radius.lg,
  },
  progressWrap: {
    gap: spacing.xs,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressLabel: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  progressPct: {
    ...typography.small,
    color: colors.primaryForeground,
    fontFamily: 'Courier',
  },
  errBox: {
    borderColor: colors.destructive,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.destructiveBg,
    padding: spacing.md,
    borderRadius: radius.md,
    gap: spacing.xs,
  },
  errTitle: {
    ...typography.body,
    color: colors.destructive,
    fontWeight: '700',
  },
  errBody: {
    ...typography.small,
    color: colors.destructive,
  },
  errHint: {
    ...typography.small,
    color: colors.destructive,
    lineHeight: 19,
  },
  diagnosisBox: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.destructive,
    gap: spacing.xs,
  },
  diagnosisTitle: {
    ...typography.small,
    color: colors.destructive,
    fontWeight: '700',
  },
  diagnosisHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  diagnosisBadge: {
    borderRadius: radius.full,
    backgroundColor: colors.destructive,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  diagnosisBadgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '800',
    fontSize: 10,
  },
  diagnosisSummary: {
    ...typography.small,
    color: colors.destructive,
    fontWeight: '600',
    lineHeight: 19,
  },
  successBanner: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
  },
  successBannerText: {
    ...typography.body,
    color: colors.success,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -spacing.xs,
    marginBottom: spacing.sm,
  },
  summaryMetric: {
    width: '50%',
    padding: spacing.xs,
  },
  summaryMetricValue: {
    ...typography.h2,
    color: colors.foreground,
    fontWeight: '800',
  },
  summaryMetricLabel: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  summaryLabel: {
    ...typography.body,
    color: colors.muted,
    flexShrink: 0,
  },
  summaryValue: {
    ...typography.small,
    color: colors.foreground,
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '70%',
  },
  grid3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -spacing.xs,
  },
  cell3: {
    width: '33.333%',
    padding: spacing.xs,
  },
  outputCaption: {
    ...typography.small,
    color: colors.muted,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  grid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -spacing.xs,
  },
  cell2: {
    width: '50%',
    padding: spacing.xs,
  },
  paramRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
  },
  paramKey: {
    ...typography.body,
    color: colors.muted,
    flexShrink: 0,
  },
  paramVal: {
    ...typography.small,
    color: colors.foreground,
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '65%',
  },
});
