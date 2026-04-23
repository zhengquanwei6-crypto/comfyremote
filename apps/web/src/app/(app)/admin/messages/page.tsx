'use client';

import type {
  CreateAdminMessageDto,
  ListMessagesResponse,
} from '@comfyremote/shared';
import { PLAN_TIER_LABELS, PLAN_TIERS } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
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

export default function AdminMessagesPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const [audience, setAudience] = React.useState<CreateAdminMessageDto['audience']>('ALL');
  const [planTier, setPlanTier] = React.useState(PLAN_TIERS.PRO_INTERNAL);
  const [role, setRole] = React.useState('USER');
  const [userIds, setUserIds] = React.useState('');
  const [type, setType] = React.useState('ADMIN');
  const [title, setTitle] = React.useState('');
  const [content, setContent] = React.useState('');
  const [linkUrl, setLinkUrl] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const listQuery = useQuery({
    queryKey: ['admin', 'messages'],
    queryFn: () =>
      apiFetch<ListMessagesResponse>('/admin/messages', {
        query: { limit: 80 },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      apiFetch('/admin/messages', {
        method: 'POST',
        body: {
          audience,
          title,
          content,
          type,
          linkUrl: linkUrl || undefined,
          ...(audience === 'PLAN_TIER' ? { planTier } : {}),
          ...(audience === 'ROLE' ? { role } : {}),
          ...(audience === 'USER_IDS'
            ? { userIds: userIds.split(',').map((value) => value.trim()).filter(Boolean) }
            : {}),
        },
      }),
    onSuccess: () => {
      toast.success('消息已发送');
      setTitle('');
      setContent('');
      setLinkUrl('');
      setUserIds('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'messages'] });
    },
    onError: (err: Error) => toast.error('发送失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="space-y-1">
        <h1 className="text-lg font-semibold">站内消息</h1>
        <p className="text-sm text-muted-foreground">
          向全体用户、指定订阅等级、角色或单独用户发送系统通知。
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">发送消息</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs text-muted-foreground">目标范围</label>
              <select
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={audience}
                onChange={(e) => setAudience(e.target.value as CreateAdminMessageDto['audience'])}
              >
                <option value="ALL">全部用户</option>
                <option value="PLAN_TIER">按订阅等级</option>
                <option value="ROLE">按角色</option>
                <option value="USER_IDS">指定用户</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">消息类型</label>
              <select
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                <option value="ADMIN">管理员消息</option>
                <option value="SYSTEM">系统通知</option>
                <option value="MAINTENANCE">维护通知</option>
                <option value="RELEASE_UPDATE">版本更新</option>
                <option value="BILLING">订阅与支付</option>
              </select>
            </div>
          </div>

          {audience === 'PLAN_TIER' && (
            <select
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={planTier}
              onChange={(e) => setPlanTier(e.target.value as typeof planTier)}
            >
              <option value={PLAN_TIERS.FREE}>{PLAN_TIER_LABELS[PLAN_TIERS.FREE]}</option>
              <option value={PLAN_TIERS.PRO_INTERNAL}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_INTERNAL]}</option>
              <option value={PLAN_TIERS.PRO_ADVANCED}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_ADVANCED]}</option>
            </select>
          )}

          {audience === 'ROLE' && (
            <select
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="USER">普通用户</option>
              <option value="ADMIN">管理员</option>
            </select>
          )}

          {audience === 'USER_IDS' && (
            <Input
              placeholder="输入用户 ID，多个用英文逗号分隔"
              value={userIds}
              onChange={(e) => setUserIds(e.target.value)}
            />
          )}

          <Input
            placeholder="消息标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="min-h-[100px] w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="消息内容"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <Input
            placeholder="可选跳转链接，例如 /releases 或 /custom-nodes"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
          <Button
            disabled={!title.trim() || !content.trim() || sendMutation.isPending}
            onClick={() => sendMutation.mutate()}
          >
            <Send className="mr-1 h-4 w-4" />
            {sendMutation.isPending ? '发送中...' : '发送消息'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">最近消息</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {listQuery.isPending && <p className="text-sm text-muted-foreground">正在加载消息...</p>}
          {items.map((item) => (
            <div key={item.id} className="rounded-md border p-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{item.title}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {(item.userEmail ?? item.userId)} · {item.type}
                  </div>
                </div>
                <Badge variant={item.isRead ? 'secondary' : 'warning'}>
                  {item.isRead ? '已读' : '未读'}
                </Badge>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{item.content}</p>
              <div className="mt-2 text-xs text-muted-foreground">
                {formatDateTime(item.createdAt)}
              </div>
            </div>
          ))}
          {listQuery.isSuccess && items.length === 0 && (
            <p className="text-sm text-muted-foreground">暂无消息记录。</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
