'use client';

import type {
  AdminSystemStats,
  ListAuditLogsResponse,
  ListJobsResponse,
} from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminTabs } from '@/components/admin-tabs';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { formatDateTime } from '@/lib/utils';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'success' | 'warning' {
  if (status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED') return 'destructive';
  if (status === 'RUNNING' || status === 'QUEUED') return 'warning';
  return 'secondary';
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const statsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => apiFetch<AdminSystemStats>('/admin/stats'),
    enabled: me?.role === 'ADMIN',
  });

  const jobsQuery = useQuery({
    queryKey: ['admin', 'jobs', 'recent'],
    queryFn: () => apiFetch<ListJobsResponse>('/admin/jobs', { query: { limit: 8 } }),
    enabled: me?.role === 'ADMIN',
  });

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit-logs', 'recent'],
    queryFn: () => apiFetch<ListAuditLogsResponse>('/admin/audit-logs', { query: { limit: 8 } }),
    enabled: me?.role === 'ADMIN',
  });

  if (me?.role !== 'ADMIN') return null;

  const stats = statsQuery.data;

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">管理总览</h1>
          <p className="text-xs text-muted-foreground">
            系统状态、最近任务和关键审计日志
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/admin/releases">发布版本</Link>
        </Button>
      </div>

      {statsQuery.isPending && (
        <p className="text-sm text-muted-foreground">加载统计中...</p>
      )}

      {stats && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">用户</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>总数</span><strong>{stats.users.total}</strong></div>
              <div className="flex justify-between"><span>活跃</span><strong>{stats.users.active}</strong></div>
              <div className="flex justify-between"><span>禁用</span><strong>{stats.users.disabled}</strong></div>
              <div className="flex justify-between"><span>管理员</span><strong>{stats.users.admins}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">任务</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>总数</span><strong>{stats.jobs.total}</strong></div>
              <div className="flex justify-between"><span>排队/运行</span><strong>{stats.jobs.queued + stats.jobs.running}</strong></div>
              <div className="flex justify-between"><span>成功/失败</span><strong>{stats.jobs.succeeded}/{stats.jobs.failed}</strong></div>
              <div className="flex justify-between"><span>成功率</span><strong>{Math.round(stats.jobs.successRate * 100)}%</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">工作流</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>总数</span><strong>{stats.workflows.total}</strong></div>
              <div className="flex justify-between"><span>启用</span><strong>{stats.workflows.active}</strong></div>
              <div className="flex justify-between"><span>共享</span><strong>{stats.workflows.shared}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">存储</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>文件数</span><strong>{stats.assets.total}</strong></div>
              <div className="flex justify-between"><span>READY/PENDING</span><strong>{stats.assets.ready}/{stats.assets.pending}</strong></div>
              <div className="flex justify-between"><span>失败</span><strong>{stats.assets.failed}</strong></div>
              <div className="flex justify-between"><span>体积</span><strong>{formatBytes(stats.assets.totalBytes)}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">队列</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>等待/运行</span><strong>{stats.queue.waiting}/{stats.queue.active}</strong></div>
              <div className="flex justify-between"><span>延迟</span><strong>{stats.queue.delayed}</strong></div>
              <div className="flex justify-between"><span>完成/失败</span><strong>{stats.queue.completed}/{stats.queue.failed}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">ComfyUI</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex items-center justify-between">
                <span>连通性</span>
                <Badge variant={stats.comfy.status === 'up' ? 'success' : 'destructive'}>
                  {stats.comfy.status === 'up' ? '在线' : '异常'}
                </Badge>
              </div>
              <div className="flex justify-between gap-3">
                <span>地址</span>
                <strong className="truncate text-right">{stats.comfy.baseUrl}</strong>
              </div>
              {stats.comfy.error ? (
                <div className="flex justify-between gap-3 text-destructive">
                  <span>错误</span>
                  <strong className="truncate text-right">{stats.comfy.error}</strong>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">当前发布</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>Android</span><strong>{stats.release.version ? `v${stats.release.version}` : '未发布'}</strong></div>
              <div className="flex justify-between gap-3"><span>标题</span><strong className="truncate text-right">{stats.release.title ?? '-'}</strong></div>
              <div className="flex justify-between"><span>发布时间</span><strong>{stats.release.publishedAt ? formatDateTime(stats.release.publishedAt) : '-'}</strong></div>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm">最近任务</CardTitle>
          <Button asChild size="sm" variant="ghost">
            <Link href="/admin/jobs">查看任务</Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {(jobsQuery.data?.items ?? []).map((job) => (
            <div key={job.id} className="rounded-md border p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono">{job.id}</span>
                <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
              </div>
              <div className="mt-1 flex justify-between text-muted-foreground">
                <span className="truncate">{job.userEmail ?? job.userId}</span>
                <span>{formatDateTime(job.createdAt)}</span>
              </div>
            </div>
          ))}
          {jobsQuery.isSuccess && (jobsQuery.data?.items.length ?? 0) === 0 && (
            <p className="text-sm text-muted-foreground">暂无任务</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">最近审计日志</CardTitle>
            <Button asChild size="sm" variant="ghost">
              <Link href="/admin/audit">查看审计</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {(auditQuery.data?.items ?? []).map((log) => (
            <div key={log.id} className="rounded-md border p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{log.action}</span>
                <span className="text-muted-foreground">{formatDateTime(log.createdAt)}</span>
              </div>
              <div className="mt-1 truncate text-muted-foreground">
                {log.targetType ?? 'system'} / {log.targetId ?? '-'} / {log.userId ?? 'anonymous'}
              </div>
            </div>
          ))}
          {auditQuery.isSuccess && (auditQuery.data?.items.length ?? 0) === 0 && (
            <p className="text-sm text-muted-foreground">暂无审计日志</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
