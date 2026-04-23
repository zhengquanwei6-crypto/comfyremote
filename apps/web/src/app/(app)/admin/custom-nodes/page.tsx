'use client';

import type {
  CustomNodeSubmissionDetail,
  ListCustomNodeSubmissionsResponse,
} from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, EyeOff, Rocket, RotateCcw, ShieldCheck, ShieldX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { AdminTabs } from '@/components/admin-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { formatDateTime } from '@/lib/utils';

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'success' | 'warning' {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'APPROVED') return 'default';
  if (status === 'REJECTED') return 'destructive';
  if (status === 'PENDING_REVIEW') return 'warning';
  return 'secondary';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'PENDING_REVIEW':
      return '待审核';
    case 'APPROVED':
      return '已通过';
    case 'REJECTED':
      return '已拒绝';
    case 'PUBLISHED':
      return '已上线';
    case 'DISABLED':
      return '已下线';
    case 'ROLLED_BACK':
      return '已回滚';
    default:
      return status;
  }
}

export default function AdminCustomNodesPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState('');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = React.useState('');
  const [disableReason, setDisableReason] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const listQuery = useQuery({
    queryKey: ['admin', 'custom-nodes', status],
    queryFn: () =>
      apiFetch<ListCustomNodeSubmissionsResponse>('/admin/custom-nodes', {
        query: {
          limit: 100,
          status: status || undefined,
        },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'custom-node', selectedId],
    queryFn: () => apiFetch<CustomNodeSubmissionDetail>(`/admin/custom-nodes/${selectedId}`),
    enabled: me?.role === 'ADMIN' && Boolean(selectedId),
  });

  const refreshSelection = () => {
    if (selectedId) {
      queryClient.invalidateQueries({ queryKey: ['admin', 'custom-node', selectedId] });
    }
    queryClient.invalidateQueries({ queryKey: ['admin', 'custom-nodes'] });
  };

  const reviewMutation = useMutation({
    mutationFn: (decision: 'APPROVED' | 'REJECTED') =>
      apiFetch(`/admin/custom-nodes/${selectedId}/review`, {
        method: 'PATCH',
        body: {
          decision,
          reviewNotes: reviewNotes || undefined,
        },
      }),
    onSuccess: () => {
      toast.success('审核结果已保存');
      setReviewNotes('');
      refreshSelection();
    },
    onError: (err: Error) => toast.error('审核失败', err.message),
  });

  const publishMutation = useMutation({
    mutationFn: (isShared: boolean) =>
      apiFetch(`/admin/custom-nodes/${selectedId}/publish`, {
        method: 'PATCH',
        body: { isShared },
      }),
    onSuccess: () => {
      toast.success('节点已发布');
      refreshSelection();
    },
    onError: (err: Error) => toast.error('发布失败', err.message),
  });

  const disableMutation = useMutation({
    mutationFn: (targetStatus: 'DISABLED' | 'ROLLED_BACK') =>
      apiFetch(`/admin/custom-nodes/${selectedId}/disable`, {
        method: 'PATCH',
        body: {
          targetStatus,
          reason: disableReason || undefined,
        },
      }),
    onSuccess: () => {
      toast.success('节点状态已更新');
      setDisableReason('');
      refreshSelection();
    },
    onError: (err: Error) => toast.error('操作失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const items = listQuery.data?.items ?? [];
  const selected = detailQuery.data ?? null;

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="space-y-1">
        <h1 className="text-lg font-semibold">自定义节点审核</h1>
        <p className="text-sm text-muted-foreground">
          第二批先按人工审核跑通：先看节点包，再决定通过、发布、下线或回滚。
        </p>
      </div>

      <div className="max-w-xs">
        <select
          className="w-full rounded-md border bg-card px-3 py-2 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">全部状态</option>
          <option value="PENDING_REVIEW">待审核</option>
          <option value="APPROVED">已通过</option>
          <option value="REJECTED">已拒绝</option>
          <option value="PUBLISHED">已上线</option>
          <option value="DISABLED">已下线</option>
          <option value="ROLLED_BACK">已回滚</option>
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">申请列表</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {listQuery.isPending && <p className="text-sm text-muted-foreground">正在加载申请...</p>}

            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full rounded-md border p-3 text-left transition-colors ${
                  selectedId === item.id ? 'border-primary bg-primary/5' : 'hover:border-primary/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">{item.name}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {item.submitterEmail ?? item.submitterId} · {item.version}
                    </div>
                  </div>
                  <Badge variant={statusVariant(item.status)}>{statusLabel(item.status)}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>{item.packageFilename}</span>
                  <span>{item.isShared ? '共享发布' : '私有发布'}</span>
                  <span>{formatDateTime(item.createdAt)}</span>
                </div>
              </button>
            ))}

            {listQuery.isSuccess && items.length === 0 && (
              <p className="text-sm text-muted-foreground">当前没有符合条件的申请。</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">审核详情</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selectedId && (
              <p className="text-sm text-muted-foreground">从左侧选择一个申请开始审核。</p>
            )}
            {selectedId && detailQuery.isPending && (
              <p className="text-sm text-muted-foreground">正在加载详情...</p>
            )}

            {selected && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-base font-medium">{selected.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {selected.submitterEmail ?? selected.submitterId} · {selected.version}
                      </div>
                    </div>
                    <Badge variant={statusVariant(selected.status)}>{statusLabel(selected.status)}</Badge>
                  </div>

                  <div className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-2">
                    <div>
                      <div className="text-xs text-muted-foreground">节点包</div>
                      <div>{selected.packageFilename}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">大小</div>
                      <div>{Math.ceil(selected.packageSizeBytes / 1024)} KB</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">可见范围</div>
                      <div>{selected.isShared ? '共享节点' : '仅提交者可用'}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">最近审核人</div>
                      <div>{selected.reviewedByEmail ?? '-'}</div>
                    </div>
                  </div>

                  {selected.description && (
                    <div>
                      <div className="text-xs text-muted-foreground">功能说明</div>
                      <div className="mt-1 rounded-md border p-3 text-sm">{selected.description}</div>
                    </div>
                  )}

                  {selected.dependencyNotes && (
                    <div>
                      <div className="text-xs text-muted-foreground">依赖说明</div>
                      <div className="mt-1 rounded-md border p-3 text-sm">{selected.dependencyNotes}</div>
                    </div>
                  )}

                  {selected.downloadUrl && (
                    <Button asChild variant="outline" size="sm">
                      <a href={selected.downloadUrl} target="_blank" rel="noreferrer">
                        下载节点包
                        <ExternalLink className="ml-1 h-3.5 w-3.5" />
                      </a>
                    </Button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-sm font-medium">审核操作</div>

                  <textarea
                    className="min-h-[90px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="填写审核意见、拒绝原因或上线说明。"
                  />

                  {selected.status === 'PENDING_REVIEW' && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={reviewMutation.isPending}
                        onClick={() => reviewMutation.mutate('APPROVED')}
                      >
                        <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                        通过审核
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={reviewMutation.isPending}
                        onClick={() => reviewMutation.mutate('REJECTED')}
                      >
                        <ShieldX className="mr-1 h-3.5 w-3.5" />
                        拒绝
                      </Button>
                    </div>
                  )}

                  {selected.status === 'APPROVED' && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(false)}
                      >
                        <Rocket className="mr-1 h-3.5 w-3.5" />
                        发布为私有
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(true)}
                      >
                        发布为共享
                      </Button>
                    </div>
                  )}

                  {(selected.status === 'APPROVED' || selected.status === 'PUBLISHED') && (
                    <div className="space-y-2 rounded-md border p-3">
                      <textarea
                        className="min-h-[70px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={disableReason}
                        onChange={(e) => setDisableReason(e.target.value)}
                        placeholder="填写下线或回滚原因。"
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={disableMutation.isPending}
                          onClick={() => disableMutation.mutate('DISABLED')}
                        >
                          <EyeOff className="mr-1 h-3.5 w-3.5" />
                          下线
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={disableMutation.isPending}
                          onClick={() => disableMutation.mutate('ROLLED_BACK')}
                        >
                          <RotateCcw className="mr-1 h-3.5 w-3.5" />
                          回滚
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-sm font-medium">审核日志</div>
                  {selected.reviewLogs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">还没有审核日志。</p>
                  ) : (
                    selected.reviewLogs.map((log) => (
                      <div key={log.id} className="rounded-md border p-3 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium">{log.action}</span>
                          <span className="text-xs text-muted-foreground">{formatDateTime(log.createdAt)}</span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {log.reviewerEmail ?? '系统'}
                        </div>
                        {log.notes && <div className="mt-2 text-sm">{log.notes}</div>}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
