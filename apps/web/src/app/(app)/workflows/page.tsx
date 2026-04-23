'use client';

import type { ListWorkflowTemplatesResponse, WorkflowTemplateSummary } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Share2, Star } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';

export default function WorkflowsListPage() {
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');

  const query = useQuery({
    queryKey: ['workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 50 },
      }),
  });

  const favQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => apiFetch<{ favoriteIds: string[] }>('/workflows/favorites'),
  });
  const favoriteIds = React.useMemo(
    () => new Set(favQuery.data?.favoriteIds ?? []),
    [favQuery.data],
  );

  const toggleFav = useMutation({
    mutationFn: async (id: string) => {
      const isFav = favoriteIds.has(id);
      await apiFetch(`/workflows/${id}/favorite`, {
        method: isFav ? 'DELETE' : 'POST',
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites'] }),
  });

  const items = React.useMemo(() => {
    const raw = query.data?.items ?? [];
    let filtered = raw;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = raw.filter(
        (w) =>
          w.name.toLowerCase().includes(q) ||
          (w.description ?? '').toLowerCase().includes(q),
      );
    }
    return [...filtered].sort((a, b) => {
      const aFav = favoriteIds.has(a.id) ? 0 : 1;
      const bFav = favoriteIds.has(b.id) ? 0 : 1;
      return aFav - bFav;
    });
  }, [query.data, search, favoriteIds]);

  const shareMutation = useMutation({
    mutationFn: ({ id, isShared }: { id: string; isShared: boolean }) =>
      apiFetch<WorkflowTemplateSummary>(`/workflows/${id}`, {
        method: 'PATCH',
        body: { isShared },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      toast.success('共享状态已更新');
    },
    onError: (err: Error) => toast.error('失败', err.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">工作流</h1>
          <p className="text-sm text-muted-foreground">选择模板提交任务</p>
        </div>
        {me?.role === 'ADMIN' && (
          <Link href="/workflows/new">
            <Button size="sm">
              <Plus className="mr-1 h-4 w-4" /> 上传工作流
            </Button>
          </Link>
        )}
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">加载中…</p>}
      {query.isError && (
        <p className="text-sm text-destructive">
          加载工作流失败
        </p>
      )}

      {(query.data?.items.length ?? 0) > 0 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索工作流…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      )}

      <div className="space-y-3">
        {items.map((wf) => (
          <Card key={wf.id} className="hover:border-primary/50 transition-colors">
            <Link href={`/workflows/${wf.id}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleFav.mutate(wf.id);
                      }}
                      className="text-muted-foreground hover:text-yellow-500 transition-colors"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          favoriteIds.has(wf.id)
                            ? 'fill-yellow-500 text-yellow-500'
                            : ''
                        }`}
                      />
                    </button>
                    <CardTitle className="text-base">{wf.name}</CardTitle>
                  </div>
                  <div className="flex gap-1.5">
                    {wf.isShared && <Badge variant="default">已共享</Badge>}
                    <Badge variant="secondary">v{wf.version}</Badge>
                  </div>
                </div>
                {wf.description && (
                  <CardDescription>{wf.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0 text-xs text-muted-foreground">
                更新于 {new Date(wf.updatedAt).toLocaleString()}
              </CardContent>
            </Link>
            {me?.role === 'ADMIN' && (
              <CardContent className="pt-0 pb-3">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={shareMutation.isPending}
                  onClick={(e) => {
                    e.preventDefault();
                    shareMutation.mutate({ id: wf.id, isShared: !wf.isShared });
                  }}
                >
                  <Share2 className="mr-1 h-3.5 w-3.5" />
                  {wf.isShared ? '取消共享' : '共享给所有人'}
                </Button>
              </CardContent>
            )}
          </Card>
        ))}
        {query.data && items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {search ? '没有匹配的工作流' : '还没有工作流，请联系管理员创建'}
          </p>
        )}
      </div>
    </div>
  );
}
