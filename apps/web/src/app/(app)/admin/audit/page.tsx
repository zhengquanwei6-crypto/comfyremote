'use client';

import type { ListAuditLogsResponse } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { AdminTabs } from '@/components/admin-tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { formatDateTime } from '@/lib/utils';

export default function AdminAuditPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const [action, setAction] = React.useState('');
  const [targetType, setTargetType] = React.useState('');
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const query = useQuery({
    queryKey: ['admin', 'audit', action, targetType],
    queryFn: () =>
      apiFetch<ListAuditLogsResponse>('/admin/audit-logs', {
        query: {
          limit: 100,
          action: action.trim() || undefined,
          targetType: targetType.trim() || undefined,
        },
      }),
    enabled: me?.role === 'ADMIN',
  });

  if (me?.role !== 'ADMIN') return null;

  const q = search.trim().toLowerCase();
  const items = (query.data?.items ?? []).filter((log) => {
    if (!q) return true;
    return (
      log.id.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      (log.userId ?? '').toLowerCase().includes(q) ||
      (log.targetId ?? '').toLowerCase().includes(q) ||
      (log.requestId ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div>
        <h1 className="text-lg font-semibold">审计日志</h1>
        <p className="text-xs text-muted-foreground">
          追踪管理员操作、发布、用户调整和关键系统事件
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          placeholder="按 action 精确过滤"
          value={action}
          onChange={(e) => setAction(e.target.value)}
        />
        <Input
          placeholder="targetType，如 user/release/job"
          value={targetType}
          onChange={(e) => setTargetType(e.target.value)}
        />
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="本页搜索"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">加载中...</p>}

      <div className="space-y-3">
        {items.map((log) => (
          <Card key={log.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="truncate text-sm">{log.action}</CardTitle>
                <Badge variant="secondary">{formatDateTime(log.createdAt)}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <div className="grid gap-1 sm:grid-cols-2">
                <span className="truncate">操作者 {log.userId ?? 'anonymous'}</span>
                <span className="truncate">目标 {log.targetType ?? '-'} / {log.targetId ?? '-'}</span>
                <span className="truncate">请求 {log.requestId ?? '-'}</span>
                <span className="truncate">IP {log.ip ?? '-'}</span>
              </div>
              {log.payload ? (
                <pre className="max-h-40 overflow-auto rounded-md bg-muted/40 p-2 text-[11px]">
                  {JSON.stringify(log.payload, null, 2)}
                </pre>
              ) : null}
            </CardContent>
          </Card>
        ))}
        {query.isSuccess && items.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            没有匹配的审计日志
          </p>
        )}
      </div>
    </div>
  );
}
