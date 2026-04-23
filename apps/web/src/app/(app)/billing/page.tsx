'use client';

import type { BillingOverview } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, PackageCheck, ShieldCheck } from 'lucide-react';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { formatDateTime } from '@/lib/utils';

export default function BillingPage() {
  const me = useAuthStore((s) => s.me);

  const overviewQuery = useQuery({
    queryKey: ['billing', 'me'],
    queryFn: () => apiFetch<BillingOverview>('/billing/me'),
    enabled: Boolean(me),
  });

  const overview = overviewQuery.data;

  return (
    <div className="space-y-4 pb-6">
      <div>
        <h1 className="text-lg font-semibold">套餐状态</h1>
        <p className="text-sm text-muted-foreground">
          这里展示当前付费内测资格、最近订单和资格历史。
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <PackageCheck className="h-4 w-4" />
            当前资格
          </CardTitle>
          <CardDescription>
            资格状态决定你是否可以申请自定义节点和使用付费内测能力。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {overviewQuery.isPending && <p className="text-muted-foreground">加载中...</p>}
          {overview && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={overview.status.isPaidActive ? 'success' : 'secondary'}>
                  {overview.status.isPaidActive ? '付费内测已生效' : '当前为免费用户'}
                </Badge>
                <Badge variant={overview.status.canSubmitCustomNodes ? 'success' : 'warning'}>
                  {overview.status.canSubmitCustomNodes ? '可申请自定义节点' : '不可申请自定义节点'}
                </Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <InfoRow label="当前套餐" value={overview.status.currentPlanTier === 'PRO_INTERNAL' ? '付费内测' : '免费'} />
                <InfoRow label="资格到期" value={formatDateTime(overview.status.planExpiresAt)} />
                <InfoRow label="生效来源" value={overview.status.activeGrantSource ?? '-'} />
                <InfoRow label="最近开通时间" value={formatDateTime(overview.status.activeGrantCreatedAt)} />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4 w-4" />
            最近订单
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {overview?.recentOrders.length ? (
            overview.recentOrders.map((order) => (
              <div key={order.id} className="rounded-md border border-border/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">{order.title}</div>
                  <div className="flex gap-2">
                    <Badge variant={order.status === 'PAID' ? 'success' : 'secondary'}>
                      {order.status}
                    </Badge>
                    <Badge variant="outline">{order.currency} {(order.amountCents / 100).toFixed(2)}</Badge>
                  </div>
                </div>
                <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <span>创建时间：{formatDateTime(order.createdAt)}</span>
                  <span>支付时间：{formatDateTime(order.paidAt)}</span>
                  <span>开始时间：{formatDateTime(order.startsAt)}</span>
                  <span>结束时间：{formatDateTime(order.endsAt)}</span>
                </div>
                {order.notes && <p className="mt-2 text-xs text-muted-foreground">{order.notes}</p>}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">暂无订单记录。</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" />
            资格历史
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {overview?.recentGrants.length ? (
            overview.recentGrants.map((grant) => (
              <div key={grant.id} className="rounded-md border border-border/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">
                    {grant.planTier === 'PRO_INTERNAL' ? '付费内测资格' : grant.planTier}
                  </div>
                  <Badge
                    variant={
                      grant.status === 'ACTIVE'
                        ? 'success'
                        : grant.status === 'REVOKED'
                          ? 'destructive'
                          : 'secondary'
                    }
                  >
                    {grant.status}
                  </Badge>
                </div>
                <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <span>生效时间：{formatDateTime(grant.startsAt)}</span>
                  <span>到期时间：{formatDateTime(grant.expiresAt)}</span>
                  <span>授予人：{grant.grantedByEmail ?? '-'}</span>
                  <span>回收人：{grant.revokedByEmail ?? '-'}</span>
                </div>
                {(grant.notes || grant.revocationReason) && (
                  <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {grant.notes && <p>备注：{grant.notes}</p>}
                    {grant.revocationReason && <p>回收原因：{grant.revocationReason}</p>}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">暂无资格记录。</p>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href="/custom-nodes">打开自定义节点申请页</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/messages">查看系统消息</Link>
        </Button>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/70 bg-muted/20 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium">{value || '-'}</div>
    </div>
  );
}
