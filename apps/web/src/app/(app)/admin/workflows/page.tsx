'use client';

import type { ListWorkflowTemplatesResponse, WorkflowTemplateDetail } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Search, Share2, UploadCloud } from 'lucide-react';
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

export default function AdminWorkflowsPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [status, setStatus] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const query = useQuery({
    queryKey: ['admin', 'workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 100, includeInactive: true },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch<WorkflowTemplateDetail>(`/workflows/${id}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'workflows'] });
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      toast.success('工作流已更新');
    },
    onError: (err: Error) => toast.error('更新失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const items = (query.data?.items ?? []).filter((item) => {
    const q = search.trim().toLowerCase();
    const matched =
      !q ||
      item.name.toLowerCase().includes(q) ||
      (item.description ?? '').toLowerCase().includes(q);
    const activeMatched =
      status === ''
        ? true
        : status === 'active'
          ? item.isActive
          : !item.isActive;
    return matched && activeMatched;
  });

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">工作流管理</h1>
          <p className="text-xs text-muted-foreground">
            上下架、共享状态和模板版本一处管理
          </p>
        </div>
        <Button asChild size="sm">
          <Link href="/workflows/new">
            <UploadCloud className="mr-1 h-4 w-4" />
            上传
          </Link>
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索工作流"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <select
          className="rounded-md border bg-card px-3 py-2 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">全部状态</option>
          <option value="active">已上架</option>
          <option value="inactive">已下架</option>
        </select>
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">加载中...</p>}

      <div className="space-y-3">
        {items.map((wf) => (
          <Card key={wf.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="truncate text-sm">{wf.name}</CardTitle>
                <div className="flex gap-1">
                  <Badge variant={wf.isActive ? 'success' : 'secondary'}>
                    {wf.isActive ? '已上架' : '已下架'}
                  </Badge>
                  <Badge variant={wf.isShared ? 'default' : 'outline'}>
                    {wf.isShared ? '共享' : '私有'}
                  </Badge>
                  <Badge variant="secondary">v{wf.version}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p className="line-clamp-2">{wf.description || '暂无描述'}</p>
              <div className="flex justify-between gap-2">
                <span className="truncate">创建者 {wf.createdById}</span>
                <span>{formatDateTime(wf.updatedAt)}</span>
              </div>
              <div className="grid gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-3">
                <div>
                  <span className="block text-[11px] text-muted-foreground">使用次数</span>
                  <strong className="text-foreground">{wf.usage.totalJobs}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-muted-foreground">成功/失败</span>
                  <strong className="text-foreground">{wf.usage.succeededJobs}/{wf.usage.failedJobs}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-muted-foreground">成功率</span>
                  <strong className="text-foreground">{Math.round(wf.usage.successRate * 100)}%</strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      id: wf.id,
                      body: { isActive: !wf.isActive },
                    })
                  }
                >
                  {wf.isActive ? (
                    <>
                      <EyeOff className="mr-1 h-3.5 w-3.5" />
                      下架
                    </>
                  ) : (
                    <>
                      <Eye className="mr-1 h-3.5 w-3.5" />
                      上架
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      id: wf.id,
                      body: { isShared: !wf.isShared },
                    })
                  }
                >
                  <Share2 className="mr-1 h-3.5 w-3.5" />
                  {wf.isShared ? '取消共享' : '共享'}
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/workflows/${wf.id}`}>查看详情</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {query.isSuccess && items.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            没有匹配的工作流
          </p>
        )}
      </div>
    </div>
  );
}
