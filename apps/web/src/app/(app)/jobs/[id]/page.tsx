'use client';

import type { JobDetail, JobStatus, ServerEvent } from '@comfyremote/shared';
import { TERMINAL_JOB_STATUSES, WS_TOPICS } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Redo2, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import * as React from 'react';

import { AssetThumb } from '@/components/asset-thumb';
import { OutputViewer } from '@/components/output-viewer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { formatDateTime } from '@/lib/utils';
import { WsClient } from '@/lib/ws-client';

const STATUS_VARIANT: Record<
  JobStatus,
  'default' | 'secondary' | 'destructive' | 'success' | 'warning' | 'outline'
> = {
  QUEUED: 'secondary',
  RUNNING: 'warning',
  SUCCEEDED: 'success',
  FAILED: 'destructive',
  CANCELLED: 'outline',
};

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const router = useRouter();
  const queryClient = useQueryClient();
  const token = useAuthStore((s) => s.accessToken);

  const jobQuery = useQuery({
    queryKey: ['job', id],
    queryFn: () => apiFetch<JobDetail>(`/jobs/${id}`),
    enabled: Boolean(id),
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (!status) return 3_000;
      if (TERMINAL_JOB_STATUSES.includes(status)) return false;
      return 3_000;
    },
  });

  // WebSocket subscription for live updates
  React.useEffect(() => {
    if (!token || !id) return;
    const client = new WsClient(token);
    client.start();

    const unsub = client.on((ev: ServerEvent) => {
      if (!('jobId' in ev) || ev.jobId !== id) return;
      queryClient.invalidateQueries({ queryKey: ['job', id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    });

    const sub = client.subscribe(WS_TOPICS.JOB(id));
    return () => {
      unsub();
      sub.close();
      client.stop();
    };
  }, [token, id, queryClient]);

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiFetch<JobDetail>(`/jobs/${id}/cancel`, { method: 'POST', body: {} }),
    onSuccess: (job) => {
      queryClient.setQueryData(['job', id], job);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      toast.success('Cancelled');
    },
    onError: (err: unknown) => {
      toast.error(
        'Could not cancel',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  // Fullscreen viewer state — `viewerAssets` is the list of asset ids the
  // viewer should paginate through; `viewerIndex` picks the initial one.
  // Tapping an output populates this from `outputAssetIds`; tapping an
  // input instead shows that single input.
  const [viewerOpen, setViewerOpen] = React.useState(false);
  const [viewerAssets, setViewerAssets] = React.useState<string[]>([]);
  const [viewerIndex, setViewerIndex] = React.useState(0);

  const job = jobQuery.data;
  const isTerminal = job ? TERMINAL_JOB_STATUSES.includes(job.status) : false;
  const canCancel = Boolean(job && !isTerminal && !cancelMutation.isPending);
  const canResubmit = Boolean(
    job && job.status !== 'CANCELLED' && isTerminal,
  );

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between">
        <Button asChild variant="ghost" size="sm">
          <Link href="/jobs">← Back</Link>
        </Button>
      </div>

      {jobQuery.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {jobQuery.isError && <p className="text-sm text-destructive">Failed to load job.</p>}

      {job && (
        <>
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="truncate font-mono text-sm">{job.id}</CardTitle>
                <Badge variant={STATUS_VARIANT[job.status]}>{job.status}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!isTerminal && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {job.status === 'QUEUED' ? 'Waiting in queue…' : 'Running…'}
                    </span>
                    <span className="font-mono">{Math.round(job.progress * 100)}%</span>
                  </div>
                  <Progress
                    value={job.progress}
                    indeterminate={job.status === 'RUNNING'}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Row label="Workflow version" value={`v${job.workflowVersion}`} />
                <Row label="Submitted" value={formatDateTime(job.createdAt)} />
                <Row label="Started" value={formatDateTime(job.startedAt)} />
                <Row label="Completed" value={formatDateTime(job.completedAt)} />
                {job.comfyPromptId && (
                  <Row label="Comfy prompt" value={job.comfyPromptId} />
                )}
              </div>

              {job.error && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                  <div className="font-medium">Error</div>
                  <div className="mt-1 whitespace-pre-wrap break-all text-xs">
                    {job.error}
                  </div>
                </div>
              )}

              {(canCancel || canResubmit) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {canCancel && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        if (window.confirm('Cancel this job?')) cancelMutation.mutate();
                      }}
                      disabled={cancelMutation.isPending}
                    >
                      {cancelMutation.isPending ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <XCircle className="mr-1.5 h-4 w-4" />
                      )}
                      Cancel
                    </Button>
                  )}
                  {canResubmit && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        router.push(
                          `/workflows/${job.workflowTemplateId}?from=${job.id}`,
                        )
                      }
                    >
                      <Redo2 className="mr-1.5 h-4 w-4" />
                      Resubmit
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {job.inputAssetIds.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Inputs</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {job.inputAssetIds.map((assetId) => (
                  <AssetThumb
                    key={assetId}
                    assetId={assetId}
                    onClick={() => {
                      setViewerAssets([assetId]);
                      setViewerIndex(0);
                      setViewerOpen(true);
                    }}
                  />
                ))}
              </CardContent>
            </Card>
          )}

          <ParamsCard params={job.params} />

          {job.outputAssetIds.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Outputs ({job.outputAssetIds.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                {job.outputAssetIds.map((assetId, idx) => (
                  <AssetThumb
                    key={assetId}
                    assetId={assetId}
                    onClick={() => {
                      setViewerAssets(job.outputAssetIds);
                      setViewerIndex(idx);
                      setViewerOpen(true);
                    }}
                  />
                ))}
              </CardContent>
            </Card>
          )}

          <OutputViewer
            open={viewerOpen}
            onOpenChange={setViewerOpen}
            assetIds={viewerAssets}
            initialIndex={viewerIndex}
          />
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="max-w-[60%] truncate font-mono text-xs">{value}</span>
    </div>
  );
}

function ParamsCard({ params }: { params: Record<string, unknown> }) {
  const entries = Object.entries(params ?? {}).filter(
    ([, v]) => v !== null && v !== '',
  );
  if (entries.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Parameters</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5 text-sm">
        {entries.map(([k, v]) => (
          <div
            key={k}
            className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 last:border-b-0"
          >
            <span className="text-muted-foreground">{k}</span>
            <span className="max-w-[65%] whitespace-pre-wrap break-words text-right text-xs">
              {renderValue(v)}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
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
