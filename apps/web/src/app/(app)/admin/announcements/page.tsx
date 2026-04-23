'use client';

import type {
  AnnouncementSummary,
  ListAnnouncementsResponse,
} from '@comfyremote/shared';
import { PLAN_TIER_LABELS, PLAN_TIERS } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pin, Trash2 } from 'lucide-react';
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

function typeVariant(type: string): 'default' | 'secondary' | 'destructive' | 'success' | 'warning' {
  if (type === 'IMPORTANT') return 'destructive';
  if (type === 'WARNING') return 'warning';
  if (type === 'UPDATE') return 'success';
  return 'secondary';
}

export default function AdminAnnouncementsPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const [title, setTitle] = React.useState('');
  const [content, setContent] = React.useState('');
  const [type, setType] = React.useState('INFO');
  const [platform, setPlatform] = React.useState('');
  const [targetPlanTier, setTargetPlanTier] = React.useState('');
  const [linkUrl, setLinkUrl] = React.useState('');
  const [isPinned, setIsPinned] = React.useState(false);
  const [requiresAck, setRequiresAck] = React.useState(false);

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const listQuery = useQuery({
    queryKey: ['admin', 'announcements'],
    queryFn: () =>
      apiFetch<ListAnnouncementsResponse>('/admin/announcements', {
        query: { limit: 50 },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<AnnouncementSummary>('/admin/announcements', {
        method: 'POST',
        body: {
          title,
          content,
          type,
          platform: platform || null,
          targetPlanTier: targetPlanTier || null,
          linkUrl: linkUrl || undefined,
          isPinned,
          requiresAck,
        },
      }),
    onSuccess: () => {
      toast.success('公告已创建');
      setTitle('');
      setContent('');
      setType('INFO');
      setPlatform('');
      setTargetPlanTier('');
      setLinkUrl('');
      setIsPinned(false);
      setRequiresAck(false);
      queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
    },
    onError: (err: Error) => toast.error('创建失败', err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch<AnnouncementSummary>(`/admin/announcements/${id}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
    },
    onError: (err: Error) => toast.error('更新失败', err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/admin/announcements/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      toast.success('公告已删除');
      queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
    },
    onError: (err: Error) => toast.error('删除失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="space-y-1">
        <h1 className="text-lg font-semibold">公告管理</h1>
        <p className="text-sm text-muted-foreground">
          面向全部用户或指定订阅等级发布更新说明、维护通知和重要提醒。
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">新建公告</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            placeholder="公告标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="min-h-[100px] w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="公告内容"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              className="rounded-md border bg-background px-3 py-2 text-sm"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="INFO">信息公告</option>
              <option value="UPDATE">更新公告</option>
              <option value="WARNING">警告公告</option>
              <option value="IMPORTANT">重要公告</option>
            </select>
            <select
              className="rounded-md border bg-background px-3 py-2 text-sm"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
            >
              <option value="">全部平台</option>
              <option value="WEB">Web</option>
              <option value="ANDROID">Android</option>
              <option value="IOS">iOS</option>
              <option value="DESKTOP">Desktop</option>
            </select>
            <select
              className="rounded-md border bg-background px-3 py-2 text-sm"
              value={targetPlanTier}
              onChange={(e) => setTargetPlanTier(e.target.value)}
            >
              <option value="">全部订阅等级</option>
              <option value={PLAN_TIERS.FREE}>{PLAN_TIER_LABELS[PLAN_TIERS.FREE]}</option>
              <option value={PLAN_TIERS.PRO_INTERNAL}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_INTERNAL]}</option>
              <option value={PLAN_TIERS.PRO_ADVANCED}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_ADVANCED]}</option>
            </select>
          </div>
          <Input
            placeholder="可选跳转链接，例如 /releases"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
              置顶
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={requiresAck}
                onChange={(e) => setRequiresAck(e.target.checked)}
              />
              需要确认
            </label>
          </div>
          <Button
            disabled={!title.trim() || !content.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            创建公告
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">公告列表</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {listQuery.isPending && <p className="text-sm text-muted-foreground">正在加载公告...</p>}
          {items.map((item) => (
            <div key={item.id} className="rounded-md border p-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {item.isPinned && <Pin className="h-3.5 w-3.5 text-primary" />}
                    <span className="font-medium text-foreground">{item.title}</span>
                    <Badge variant={typeVariant(item.type)}>{item.type}</Badge>
                    {item.requiresAck && <Badge variant="warning">需确认</Badge>}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {(item.platform ?? '全部平台')} · {(item.targetPlanTier ? PLAN_TIER_LABELS[item.targetPlanTier as keyof typeof PLAN_TIER_LABELS] : '全部订阅')} · {formatDateTime(item.createdAt)}
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateMutation.isPending}
                    onClick={() =>
                      updateMutation.mutate({
                        id: item.id,
                        body: { isPinned: !item.isPinned },
                      })
                    }
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateMutation.isPending}
                    onClick={() =>
                      updateMutation.mutate({
                        id: item.id,
                        body: { endsAt: new Date().toISOString() },
                      })
                    }
                  >
                    结束
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(item.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{item.content}</p>
            </div>
          ))}
          {listQuery.isSuccess && items.length === 0 && (
            <p className="text-sm text-muted-foreground">暂无公告。</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
