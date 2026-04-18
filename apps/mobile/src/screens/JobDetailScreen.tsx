import type { JobDetail, ServerEvent, JobStatus } from '@comfyremote/shared';
import { TERMINAL_JOB_STATUSES, WS_TOPICS } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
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

  // Haptic chime on terminal transitions. We remember the previous
  // status across renders so we fire exactly once when e.g.
  // RUNNING -> SUCCEEDED arrives via WS/poll, not on every refetch.
  const prevStatus = React.useRef<JobStatus | null>(null);
  React.useEffect(() => {
    const status = job?.status;
    if (!status) return;
    const prev = prevStatus.current;
    if (prev && prev !== status) {
      if (status === 'SUCCEEDED') haptics.success();
      else if (status === 'FAILED') haptics.error();
      else if (status === 'CANCELLED') haptics.warning();
    }
    prevStatus.current = status;
  }, [job?.status]);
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
            <Card>
              <CardHeader
                title={job.id}
                right={<StatusBadge status={job.status} />}
              />
              <CardBody>
                {!isTerminal && (
                  <View style={styles.progressWrap}>
                    <View style={styles.progressHeader}>
                      <Text style={styles.progressLabel}>
                        {job.status === 'QUEUED' ? '队列等待中…' : '正在运行…'}
                      </Text>
                      <Text style={styles.progressPct}>
                        {Math.round(job.progress * 100)}%
                      </Text>
                    </View>
                    <Progress
                      value={job.progress}
                      indeterminate={job.status === 'RUNNING'}
                    />
                  </View>
                )}

                <Row label="版本" value={`v${job.workflowVersion}`} />
                <Row label="创建于" value={formatDateTime(job.createdAt)} />
                <Row label="开始于" value={formatDateTime(job.startedAt)} />
                <Row label="完成于" value={formatDateTime(job.completedAt)} />
                {job.comfyPromptId && (
                  <Row label="Comfy ID" value={job.comfyPromptId} />
                )}

                {job.error ? <ErrorBox message={job.error} /> : null}

                {(canCancel || canResubmit) && (
                  <View style={styles.actions}>
                    {canCancel && (
                      <Button
                        title="取消"
                        variant="destructive"
                        size="sm"
                        onPress={confirmCancel}
                        loading={cancelMutation.isPending}
                      />
                    )}
                    {canResubmit && (
                      <Button
                        title="重新提交"
                        variant="secondary"
                        size="sm"
                        onPress={() =>
                          navigation.navigate('WorkflowDetail', {
                            workflowId: job.workflowTemplateId,
                            fromJobId: job.id,
                          })
                        }
                      />
                    )}
                  </View>
                )}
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

            {job.outputAssetIds.length > 0 && (
              <Card delay={180}>
                <CardHeader
                  title={`输出 (${job.outputAssetIds.length})`}
                />
                <CardBody>
                  <View style={styles.grid2}>
                    {job.outputAssetIds.map((id, idx) => (
                      <Animated.View
                        key={id}
                        entering={FadeIn.delay(220 + idx * 80)
                          .duration(320)
                          .springify()}
                        style={styles.cell2}
                      >
                        <AssetThumb
                          assetId={id}
                          onPress={() => {
                            haptics.light();
                            setViewerAssets(job.outputAssetIds);
                            setViewerIndex(idx);
                            setViewerOpen(true);
                          }}
                        />
                      </Animated.View>
                    ))}
                  </View>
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

/**
 * Pulsing red outline for the job error box. The border fades between
 * 0.3 and 1.0 opacity on a slow loop so it "breathes" without being
 * distracting, and we use scale 1.00→1.02 on entry to grab attention.
 */
function ErrorBox({ message }: { message: string }) {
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
    </Animated.View>
  );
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
  progressWrap: {
    gap: spacing.xs,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressLabel: {
    ...typography.small,
    color: colors.muted,
  },
  progressPct: {
    ...typography.small,
    color: colors.mutedStrong,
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
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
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
