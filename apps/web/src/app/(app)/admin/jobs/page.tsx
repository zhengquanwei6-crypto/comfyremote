'use client';

import type { JobDetail, JobStatus, ListJobsResponse } from '@comfyremote/shared';
import { JOB_STATUSES, TERMINAL_JOB_STATUSES } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { AdminTabs } from '@/components/admin-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { formatDateTime } from '@/lib/utils';

const statusOptions: Array<{ value: '' | JobStatus; label: string }> = [
  { value: '', label: '全部状态' },
  { value: JOB_STATUSES.QUEUED, label: '排队中' },
  { value: JOB_STATUSES.RUNNING, label: '运行中' },
  { value: JOB_STATUSES.SUCCEEDED, label: '已成功' },
  { value: JOB_STATUSES.FAILED, label: '失败' },
  { value: JOB_STATUSES.CANCELLED, label: '已取消' },
];

function statusVariant(status: JobStatus) {
  if (status === JOB_STATUSES.SUCCEEDED) return 'success';
  if (status === JOB_STATUSES.FAILED) return 'destructive';
  if (status === JOB_STATUSES.RUNNING || status === JOB_STATUSES.QUEUED) return 'warning';
  return 'secondary';
}

export default function AdminJobsPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<'' | JobStatus>('');
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const query = useQuery({
    queryKey: ['admin', 'jobs', status],
    queryFn: () =>
      apiFetch<ListJobsResponse>('/admin/jobs', {
        query: { limit: 100, status: status || undefined },
      }),
    enabled: me?.role === 'ADMIN',
    refetchInterval: 5_000,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<JobDetail>(`/admin/jobs/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
      toast.success('任务已取消');
    },
    onError: (err: Error) => toast.error('取消失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const q = search.trim().toLowerCase();
  const items = (query.data?.items ?? []).filter((job) => {
    if (!q) return true;
    return (
      job.id.toLowerCase().includes(q) ||
      job.userId.toLowerCase().includes(q) ||
      (job.userEmail ?? '').toLowerCase().includes(q) ||
      job.workflowTemplateId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div>
        <h1 className="text-lg font-semibold">任务管理</h1>
        <p className="text-xs text-muted-foreground">
          全站任务状态、用户筛选和异常任务取消
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <select
          className="rounded-md border bg-card px-3 py-2 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value as '' | JobStatus)}
        >
          {statusOptions.map((item) => (
            <option key={item.value || 'all'} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索任务 ID、用户邮箱、工作流 ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">加载中...</p>}

      <div className="space-y-3">
        {items.map((job) => {
          const cancellable = !TERMINAL_JOB_STATUSES.includes(job.status);
          return (
            <Card key={job.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="truncate font-mono text-sm">{job.id}</CardTitle>
                  <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <div className="grid gap-1 sm:grid-cols-2">
                  <span className="truncate">用户 {job.userEmail ?? job.userId}</span>
                  <span className="truncate">工作流 {job.workflowTemplateId}</span>
                  <span>批次 {job.batchCount} · 进度 {Math.round(job.progress * 100)}%</span>
                  <span>{formatDateTime(job.createdAt)}</span>
                </div>
                {job.error && (
                  <p className="rounded-md bg-destructive/10 p-2 text-destructive">
                    {job.error}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/jobs/${job.id}`}>查看详情</Link>
                  </Button>
                  {cancellable && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={cancelMutation.isPending}
                      onClick={() => cancelMutation.mutate(job.id)}
                    >
                      <Ban className="mr-1 h-3.5 w-3.5" />
                      取消任务
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {query.isSuccess && items.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            没有匹配的任务
          </p>
        )}
      </div>
    </div>
  );
}
