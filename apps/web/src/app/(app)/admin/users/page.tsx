'use client';

import type { AdminUserUsage, BillingOverview, Me } from '@comfyremote/shared';
import { PLAN_TIER_LABELS, PLAN_TIERS } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CreditCard,
  Shield,
  ShieldOff,
  UserCheck,
  UserX,
} from 'lucide-react';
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

interface ListUsersResponse {
  items: Me[];
  nextCursor: string | null;
}

export default function AdminUsersPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState('');
  const [role, setRole] = React.useState('');
  const [planTier, setPlanTier] = React.useState('');
  const [active, setActive] = React.useState('');
  const [usageUserId, setUsageUserId] = React.useState<string | null>(null);
  const [billingUserId, setBillingUserId] = React.useState<string | null>(null);
  const [grantPlanTier, setGrantPlanTier] = React.useState<(typeof PLAN_TIERS)[keyof typeof PLAN_TIERS]>(
    PLAN_TIERS.PRO_INTERNAL,
  );
  const [grantDays, setGrantDays] = React.useState('30');
  const [grantAmountYuan, setGrantAmountYuan] = React.useState('39');
  const [grantNotes, setGrantNotes] = React.useState('');

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', search, role, planTier, active],
    queryFn: () =>
      apiFetch<ListUsersResponse>('/admin/users', {
        query: {
          limit: 100,
          search: search.trim() || undefined,
          role: role || undefined,
          planTier: planTier || undefined,
          isActive: active || undefined,
        },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const usageQuery = useQuery({
    queryKey: ['admin', 'users', usageUserId, 'usage'],
    queryFn: () => apiFetch<AdminUserUsage>(`/admin/users/${usageUserId}/usage`),
    enabled: me?.role === 'ADMIN' && Boolean(usageUserId),
  });

  const billingQuery = useQuery({
    queryKey: ['admin', 'users', billingUserId, 'billing'],
    queryFn: () => apiFetch<BillingOverview>(`/admin/users/${billingUserId}/billing`),
    enabled: me?.role === 'ADMIN' && Boolean(billingUserId),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      apiFetch<Me>(`/admin/users/${id}`, { method: 'PATCH', body: data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast.success('用户信息已更新');
    },
    onError: (err: Error) => {
      toast.error('更新失败', err.message);
    },
  });

  const grantMutation = useMutation({
    mutationFn: (userId: string) =>
      apiFetch<BillingOverview>(`/admin/users/${userId}/billing/grant`, {
        method: 'POST',
        body: {
          planTier: grantPlanTier,
          durationDays: Number.parseInt(grantDays, 10) || 30,
          amountCents: Math.max(0, Math.round((Number.parseFloat(grantAmountYuan) || 0) * 100)),
          title: '管理员手动开通资格',
          notes: grantNotes.trim() || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users', billingUserId, 'billing'] });
      toast.success('订阅资格已发放');
    },
    onError: (err: Error) => toast.error('发放失败', err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) =>
      apiFetch<BillingOverview>(`/admin/users/${userId}/billing/revoke`, {
        method: 'POST',
        body: {
          reason: grantNotes.trim() || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users', billingUserId, 'billing'] });
      toast.success('订阅资格已回收');
    },
    onError: (err: Error) => toast.error('回收失败', err.message),
  });

  if (me?.role !== 'ADMIN') return null;

  const users = usersQuery.data?.items ?? [];

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="space-y-1">
        <h1 className="text-lg font-semibold">用户与订阅</h1>
        <p className="text-sm text-muted-foreground">
          按角色、订阅等级和状态筛选用户，并查看用量、发放订阅资格或回收权限。
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <Input
          placeholder="搜索邮箱、昵称或用户 ID"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="rounded-md border bg-card px-3 py-2 text-sm"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="">全部角色</option>
          <option value="USER">普通用户</option>
          <option value="ADMIN">管理员</option>
        </select>
        <select
          className="rounded-md border bg-card px-3 py-2 text-sm"
          value={planTier}
          onChange={(e) => setPlanTier(e.target.value)}
        >
          <option value="">全部订阅等级</option>
          <option value={PLAN_TIERS.FREE}>{PLAN_TIER_LABELS[PLAN_TIERS.FREE]}</option>
          <option value={PLAN_TIERS.PRO_INTERNAL}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_INTERNAL]}</option>
          <option value={PLAN_TIERS.PRO_ADVANCED}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_ADVANCED]}</option>
        </select>
        <select
          className="rounded-md border bg-card px-3 py-2 text-sm"
          value={active}
          onChange={(e) => setActive(e.target.value)}
        >
          <option value="">全部状态</option>
          <option value="true">启用</option>
          <option value="false">停用</option>
        </select>
      </div>

      {usersQuery.isPending && <p className="text-sm text-muted-foreground">正在加载用户列表...</p>}

      {users.map((user) => {
        const billingOpen = billingUserId === user.id;
        const usageOpen = usageUserId === user.id;

        return (
          <Card key={user.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="truncate text-sm">{user.displayName || user.email}</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant={user.role === 'ADMIN' ? 'default' : 'secondary'}>
                    {user.role === 'ADMIN' ? '管理员' : '普通用户'}
                  </Badge>
                  <Badge variant={user.planTier === PLAN_TIERS.FREE ? 'secondary' : 'success'}>
                    {PLAN_TIER_LABELS[user.planTier]}
                  </Badge>
                  <Badge variant={user.isActive ? 'success' : 'destructive'}>
                    {user.isActive ? '已启用' : '已停用'}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-muted-foreground">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{user.email}</span>
                <span>注册时间：{formatDateTime(user.createdAt)}</span>
              </div>

              <div className="grid gap-1 sm:grid-cols-2">
                <span>最近登录：{formatDateTime(user.lastLoginAt)}</span>
                <span>订阅到期：{formatDateTime(user.planExpiresAt)}</span>
                <span>节点上传资格：{user.capabilities.canSubmitCustomNodes ? '允许申请' : '未开放'}</span>
                <span>当前订阅：{PLAN_TIER_LABELS[user.planTier]}</span>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUsageUserId((id) => (id === user.id ? null : user.id))}
                >
                  <Activity className="mr-1 h-3.5 w-3.5" />
                  {usageOpen ? '收起用量' : '查看用量'}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBillingUserId((id) => (id === user.id ? null : user.id));
                    setGrantNotes('');
                    setGrantPlanTier(user.planTier === PLAN_TIERS.PRO_ADVANCED ? PLAN_TIERS.PRO_ADVANCED : PLAN_TIERS.PRO_INTERNAL);
                  }}
                >
                  <CreditCard className="mr-1 h-3.5 w-3.5" />
                  {billingOpen ? '收起订阅' : '订阅管理'}
                </Button>

                {user.id !== me.id && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          id: user.id,
                          data: { isActive: !user.isActive },
                        })
                      }
                    >
                      {user.isActive ? (
                        <>
                          <UserX className="mr-1 h-3.5 w-3.5" />
                          停用账号
                        </>
                      ) : (
                        <>
                          <UserCheck className="mr-1 h-3.5 w-3.5" />
                          启用账号
                        </>
                      )}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          id: user.id,
                          data: { role: user.role === 'ADMIN' ? 'USER' : 'ADMIN' },
                        })
                      }
                    >
                      {user.role === 'ADMIN' ? (
                        <>
                          <ShieldOff className="mr-1 h-3.5 w-3.5" />
                          取消管理员
                        </>
                      ) : (
                        <>
                          <Shield className="mr-1 h-3.5 w-3.5" />
                          设为管理员
                        </>
                      )}
                    </Button>
                  </>
                )}
              </div>

              {usageOpen && (
                <UserUsagePanel usage={usageQuery.data} loading={usageQuery.isPending} />
              )}

              {billingOpen && (
                <BillingPanel
                  overview={billingQuery.data}
                  loading={billingQuery.isPending}
                  grantDays={grantDays}
                  grantPlanTier={grantPlanTier}
                  setGrantPlanTier={setGrantPlanTier}
                  setGrantDays={setGrantDays}
                  grantAmountYuan={grantAmountYuan}
                  setGrantAmountYuan={setGrantAmountYuan}
                  grantNotes={grantNotes}
                  setGrantNotes={setGrantNotes}
                  onGrant={() => grantMutation.mutate(user.id)}
                  onRevoke={() => revokeMutation.mutate(user.id)}
                  busy={grantMutation.isPending || revokeMutation.isPending}
                />
              )}
            </CardContent>
          </Card>
        );
      })}

      {usersQuery.isSuccess && users.length === 0 && (
        <p className="text-sm text-muted-foreground">没有匹配到用户。</p>
      )}
    </div>
  );
}

function UserUsagePanel({
  usage,
  loading,
}: {
  usage?: AdminUserUsage;
  loading: boolean;
}) {
  if (loading) {
    return <p className="rounded-md border p-2 text-xs">正在加载用量数据...</p>;
  }
  if (!usage) return null;

  return (
    <div className="grid gap-2 rounded-md border bg-muted/30 p-2 text-xs sm:grid-cols-3">
      <div>
        <div className="font-medium text-foreground">任务</div>
        <div>总数：{usage.jobs.total}</div>
        <div>成功 / 失败：{usage.jobs.succeeded}/{usage.jobs.failed}</div>
        <div>排队 / 运行：{usage.jobs.queued + usage.jobs.running}</div>
      </div>
      <div>
        <div className="font-medium text-foreground">工作流</div>
        <div>总数：{usage.workflows.total}</div>
        <div>启用：{usage.workflows.active}</div>
        <div>共享：{usage.workflows.shared}</div>
      </div>
      <div>
        <div className="font-medium text-foreground">资产</div>
        <div>总数：{usage.assets.total}</div>
        <div>输出图：{usage.assets.outputs}</div>
        <div>最近任务：{usage.lastJobAt ? formatDateTime(usage.lastJobAt) : '-'}</div>
      </div>
    </div>
  );
}

function BillingPanel({
  overview,
  loading,
  grantPlanTier,
  grantDays,
  setGrantPlanTier,
  setGrantDays,
  grantAmountYuan,
  setGrantAmountYuan,
  grantNotes,
  setGrantNotes,
  onGrant,
  onRevoke,
  busy,
}: {
  overview?: BillingOverview;
  loading: boolean;
  grantPlanTier: (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS];
  grantDays: string;
  setGrantPlanTier: (value: (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS]) => void;
  setGrantDays: (value: string) => void;
  grantAmountYuan: string;
  setGrantAmountYuan: (value: string) => void;
  grantNotes: string;
  setGrantNotes: (value: string) => void;
  onGrant: () => void;
  onRevoke: () => void;
  busy: boolean;
}) {
  return (
    <div className="space-y-3 rounded-md border border-primary/20 bg-primary/5 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-foreground">订阅资格管理</div>
        {overview && (
          <Badge variant={overview.status.isPaidActive ? 'success' : 'secondary'}>
            {overview.status.isPaidActive ? '已生效' : '未生效'}
          </Badge>
        )}
      </div>

      {loading && <p className="text-muted-foreground">正在加载订阅数据...</p>}

      {overview && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <InfoCard label="当前订阅" value={PLAN_TIER_LABELS[overview.status.currentPlanTier]} />
            <InfoCard label="到期时间" value={formatDateTime(overview.status.planExpiresAt)} />
            <InfoCard
              label="节点上传申请"
              value={overview.status.canSubmitCustomNodes ? '允许' : '不允许'}
            />
            <InfoCard
              label="最近开通"
              value={formatDateTime(overview.status.activeGrantCreatedAt)}
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1 rounded-md border border-border/60 bg-background/70 p-3">
              <div className="font-medium text-foreground">发放资格</div>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">订阅等级</span>
                  <select
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={grantPlanTier}
                    onChange={(e) =>
                      setGrantPlanTier(e.target.value as (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS])
                    }
                  >
                    <option value={PLAN_TIERS.PRO_INTERNAL}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_INTERNAL]}</option>
                    <option value={PLAN_TIERS.PRO_ADVANCED}>{PLAN_TIER_LABELS[PLAN_TIERS.PRO_ADVANCED]}</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">有效天数</span>
                  <Input
                    type="number"
                    min={1}
                    max={366}
                    value={grantDays}
                    onChange={(e) => setGrantDays(e.target.value)}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">金额（元）</span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={grantAmountYuan}
                    onChange={(e) => setGrantAmountYuan(e.target.value)}
                  />
                </label>
              </div>
              <label className="space-y-1">
                <span className="text-muted-foreground">备注</span>
                <Input value={grantNotes} onChange={(e) => setGrantNotes(e.target.value)} />
              </label>
              <div className="flex gap-2">
                <Button size="sm" onClick={onGrant} disabled={busy}>
                  发放资格
                </Button>
                <Button size="sm" variant="outline" onClick={onRevoke} disabled={busy}>
                  回收资格
                </Button>
              </div>
            </div>

            <div className="space-y-2 rounded-md border border-border/60 bg-background/70 p-3">
              <div className="font-medium text-foreground">最近订单</div>
              {overview.recentOrders.length === 0 ? (
                <p className="text-muted-foreground">暂无订单记录。</p>
              ) : (
                overview.recentOrders.slice(0, 3).map((order) => (
                  <div key={order.id} className="rounded-md border px-2 py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{order.title}</span>
                      <Badge variant={order.status === 'PAID' ? 'success' : 'secondary'}>
                        {order.status}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground">
                      {order.currency} {(order.amountCents / 100).toFixed(2)} · {formatDateTime(order.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-background/70 p-3">
      <div className="text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium text-foreground">{value || '-'}</div>
    </div>
  );
}
