'use client';

import type {
  CustomNodeSubmissionDetail,
  CustomNodeSubmissionSummary,
  CustomNodeUploadTicket,
  ListCustomNodeSubmissionsResponse,
  PresignCustomNodeUploadDto,
} from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { AlertCircle, ExternalLink, FileUp, Lock, Sparkles } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiFetch, putBinary } from '@/lib/api-client';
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

export default function CustomNodesPage() {
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [version, setVersion] = React.useState('1.0.0');
  const [dependencyNotes, setDependencyNotes] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);

  const listQuery = useQuery({
    queryKey: ['custom-nodes', 'mine'],
    queryFn: () =>
      apiFetch<ListCustomNodeSubmissionsResponse>('/custom-nodes/submissions/me', {
        query: { limit: 50 },
      }),
    enabled: Boolean(me),
  });

  const detailQuery = useQuery({
    queryKey: ['custom-nodes', 'mine', selectedId],
    queryFn: () => apiFetch<CustomNodeSubmissionDetail>(`/custom-nodes/submissions/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('请先选择节点包文件。');

      const uploadBody: PresignCustomNodeUploadDto = {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      };
      const ticket = await apiFetch<CustomNodeUploadTicket>('/custom-nodes/uploads/presign', {
        method: 'POST',
        body: uploadBody,
      });

      await putBinary(ticket.uploadUrl, file, ticket.headers);

      return apiFetch<CustomNodeSubmissionSummary>('/custom-nodes/submissions', {
        method: 'POST',
        body: {
          name,
          description: description || undefined,
          version,
          packageFilename: file.name,
          packageMimeType: file.type || 'application/octet-stream',
          packageSizeBytes: file.size,
          storageKey: ticket.storageKey,
          dependencyNotes: dependencyNotes || undefined,
        },
      });
    },
    onSuccess: (submission) => {
      toast.success('自定义节点申请已提交');
      setName('');
      setDescription('');
      setVersion('1.0.0');
      setDependencyNotes('');
      setFile(null);
      setSelectedId(submission.id);
      queryClient.invalidateQueries({ queryKey: ['custom-nodes', 'mine'] });
      queryClient.invalidateQueries({ queryKey: ['custom-nodes', 'mine', submission.id] });
    },
    onError: (err: Error) => {
      toast.error('提交失败', err.message);
    },
  });

  const items = listQuery.data?.items ?? [];
  const selected = detailQuery.data ?? null;
  const canSubmit = Boolean(me?.capabilities.canSubmitCustomNodes);

  return (
    <div className="space-y-4 pb-6">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">自定义节点申请</h1>
        <p className="text-sm text-muted-foreground">
          节点包不会直接上线。提交后需要管理员审核，通过并发布后才会进入可用状态。
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">当前权益</CardTitle>
              <CardDescription>第二批先按“付费内测审核制”运行。</CardDescription>
            </div>
            <Badge variant={canSubmit ? 'success' : 'secondary'}>
              {canSubmit ? '可申请上传' : '仅基础能力'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{me?.planTier === 'PRO_INTERNAL' ? '付费内测' : '免费'}</Badge>
            <Badge variant={canSubmit ? 'success' : 'warning'}>
              {canSubmit ? '已开启节点申请' : '未开启节点申请'}
            </Badge>
          </div>
          {!canSubmit && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
              <div className="flex items-start gap-2">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p>免费用户不能上传自定义节点。</p>
                  <p className="text-xs text-amber-200/80">
                    等你被切到付费内测档后，这里会自动开放上传申请。
                  </p>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">提交节点申请</CardTitle>
            <CardDescription>
              建议上传 `.zip`、`.tar.gz`、`.tgz` 或 `.7z`，并写清依赖与用途。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>节点名称</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 Qwen Scene Tools" />
              </div>
              <div>
                <Label>版本号</Label>
                <Input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.0.0" />
              </div>
            </div>

            <div>
              <Label>功能说明</Label>
              <textarea
                className="mt-1 min-h-[90px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="说明这个节点解决什么问题、会插入到哪类工作流、为什么值得上线。"
              />
            </div>

            <div>
              <Label>依赖说明</Label>
              <textarea
                className="mt-1 min-h-[90px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={dependencyNotes}
                onChange={(e) => setDependencyNotes(e.target.value)}
                placeholder="例如依赖某个 Python 包、某个基础模型、某类 ComfyUI 版本。"
              />
            </div>

            <div className="space-y-2">
              <Label>节点包文件</Label>
              <div className="rounded-md border border-dashed p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                  <FileUp className="h-4 w-4" />
                  <span>{file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : '点击选择节点包文件'}</span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".zip,.tar,.gz,.tgz,.7z,.tar.gz"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>

            <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p>上传不等于上线。</p>
                  <p>第一版默认审核通过后仅“提交者本人 + 管理员”可见，除非管理员主动发布为共享节点。</p>
                </div>
              </div>
            </div>

            <Button
              disabled={!canSubmit || !file || !name.trim() || !version.trim() || submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
            >
              <Sparkles className="mr-1 h-4 w-4" />
              {submitMutation.isPending ? '提交中...' : '提交申请'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">我的申请</CardTitle>
            <CardDescription>查看审核进度、审核说明和当前可见范围。</CardDescription>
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
                      {item.version} · {item.packageFilename}
                    </div>
                  </div>
                  <Badge variant={statusVariant(item.status)}>{statusLabel(item.status)}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>提交于 {formatDateTime(item.createdAt)}</span>
                  <span>{item.isShared ? '共享发布' : '私有发布'}</span>
                </div>
              </button>
            ))}

            {listQuery.isSuccess && items.length === 0 && (
              <p className="text-sm text-muted-foreground">还没有任何节点申请。</p>
            )}

            {selected && (
              <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-foreground">{selected.name}</div>
                    <div className="text-xs text-muted-foreground">{selected.packageFilename}</div>
                  </div>
                  <Badge variant={statusVariant(selected.status)}>{statusLabel(selected.status)}</Badge>
                </div>

                <div className="space-y-1 text-sm">
                  {selected.description && <p>{selected.description}</p>}
                  {selected.dependencyNotes && (
                    <p className="text-muted-foreground">依赖：{selected.dependencyNotes}</p>
                  )}
                  {selected.reviewNotes && (
                    <p className="rounded-md border border-amber-500/20 bg-amber-500/10 p-2 text-amber-100">
                      审核说明：{selected.reviewNotes}
                    </p>
                  )}
                </div>

                {selected.downloadUrl && (
                  <Button asChild variant="outline" size="sm">
                    <a href={selected.downloadUrl} target="_blank" rel="noreferrer">
                      下载已提交节点包
                      <ExternalLink className="ml-1 h-3.5 w-3.5" />
                    </a>
                  </Button>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">审核记录</div>
                  {selected.reviewLogs.length === 0 ? (
                    <p className="text-xs text-muted-foreground">还没有审核日志。</p>
                  ) : (
                    selected.reviewLogs.map((log) => (
                      <div key={log.id} className="rounded-md border p-2 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-foreground">{log.action}</span>
                          <span className="text-muted-foreground">{formatDateTime(log.createdAt)}</span>
                        </div>
                        <div className="mt-1 text-muted-foreground">
                          {log.reviewerEmail ?? '系统'} {log.notes ? `· ${log.notes}` : ''}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {selectedId && detailQuery.isPending && (
              <p className="text-xs text-muted-foreground">正在加载详情...</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">管理员审核侧入口</CardTitle>
          <CardDescription>如果你是管理员，可以直接进入审核页处理节点申请。</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/custom-nodes">打开管理员节点审核页</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
