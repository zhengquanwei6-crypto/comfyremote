'use client';

import type { AuthMeResponse } from '@comfyremote/shared';
import { useMutation } from '@tanstack/react-query';
import { Check, CreditCard, KeyRound, Pencil, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { formatDateTime } from '@/lib/utils';

export default function ProfilePage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const setMe = useAuthStore((s) => s.setMe);
  const clear = useAuthStore((s) => s.clear);
  const refreshToken = useAuthStore((s) => s.refreshToken);

  const [editingName, setEditingName] = React.useState(false);
  const [displayName, setDisplayName] = React.useState('');
  const [pwOpen, setPwOpen] = React.useState(false);
  const [currentPw, setCurrentPw] = React.useState('');
  const [newPw, setNewPw] = React.useState('');
  const [confirmPw, setConfirmPw] = React.useState('');

  const nameMut = useMutation({
    mutationFn: () =>
      apiFetch<AuthMeResponse>('/auth/profile', {
        method: 'PATCH',
        body: { displayName },
      }),
    onSuccess: (res) => {
      setMe(res.user);
      setEditingName(false);
      toast.success('显示名称已更新');
    },
    onError: (err: Error) => toast.error('更新失败', err.message),
  });

  const pwMut = useMutation({
    mutationFn: () =>
      apiFetch('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: currentPw, newPassword: newPw },
      }),
    onSuccess: () => {
      toast.success('密码已修改，请重新登录');
      setPwOpen(false);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      clear();
      router.replace('/login');
    },
    onError: (err: unknown) => {
      toast.error('修改失败', err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  async function onLogout() {
    if (refreshToken) {
      try {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: { refreshToken },
        });
      } catch {
        // ignore logout failure
      }
    }
    clear();
    router.replace('/login');
  }

  if (!me) {
    return <p className="text-sm text-muted-foreground">加载中...</p>;
  }

  const isPaid = me.planTier === 'PRO_INTERNAL';

  return (
    <div className="space-y-4 pb-6">
      <div>
        <h1 className="text-lg font-semibold">个人中心</h1>
        <p className="text-sm text-muted-foreground">
          管理账号信息、付费内测状态和高阶能力入口。
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            {editingName ? (
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="显示名称"
                  className="h-9 text-sm"
                  maxLength={64}
                  autoFocus
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!displayName.trim() || nameMut.isPending}
                  onClick={() => nameMut.mutate()}
                >
                  <Check className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setEditingName(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <CardTitle>{me.displayName ?? me.email}</CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDisplayName(me.displayName ?? '');
                    setEditingName(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
          </div>
          <CardDescription>{me.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Row label="角色" value={me.role === 'ADMIN' ? '管理员' : '普通用户'} />
          <Row label="套餐">
            <Badge variant={isPaid ? 'success' : 'secondary'}>
              {isPaid ? '付费内测' : '免费'}
            </Badge>
          </Row>
          <Row label="账户状态">
            <Badge variant={me.isActive ? 'success' : 'destructive'}>
              {me.isActive ? '启用中' : '已禁用'}
            </Badge>
          </Row>
          <Row label="资格到期" value={formatDateTime(me.planExpiresAt)} />
          <Row label="节点申请权限">
            <Badge variant={me.capabilities.canSubmitCustomNodes ? 'success' : 'warning'}>
              {me.capabilities.canSubmitCustomNodes ? '已开启' : '未开启'}
            </Badge>
          </Row>
          <Row label="创建时间" value={formatDateTime(me.createdAt)} />
          <Row label="上次登录" value={formatDateTime(me.lastLoginAt)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4 w-4" />
            套餐与资格
          </CardTitle>
          <CardDescription>
            查看当前资格、订单记录和内测权益生效情况。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={isPaid ? 'success' : 'secondary'}>
              {isPaid ? '付费内测已开通' : '当前为免费用户'}
            </Badge>
            {me.planExpiresAt && (
              <span className="text-muted-foreground">
                有效期至 {formatDateTime(me.planExpiresAt)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/billing">打开套餐状态页</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/messages">查看系统消息</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4" />
            高阶能力
          </CardTitle>
          <CardDescription>
            自定义节点不会直接上线。付费内测用户可以提交申请，管理员审核后才会开放使用。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/custom-nodes">打开自定义节点申请页</Link>
          </Button>
          {me.role === 'ADMIN' && (
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/custom-nodes">打开管理员审核页</Link>
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" />
            安全设置
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pwOpen ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">当前密码</Label>
                <Input
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">新密码（至少 8 位）</Label>
                <Input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">确认新密码</Label>
                <Input
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
              {newPw && confirmPw && newPw !== confirmPw && (
                <p className="text-xs text-destructive">两次输入的新密码不一致。</p>
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={
                    !currentPw || !newPw || newPw.length < 8 || newPw !== confirmPw || pwMut.isPending
                  }
                  onClick={() => pwMut.mutate()}
                >
                  {pwMut.isPending ? '提交中...' : '修改密码'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPwOpen(false);
                    setCurrentPw('');
                    setNewPw('');
                    setConfirmPw('');
                  }}
                >
                  取消
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setPwOpen(true)}>
              修改密码
            </Button>
          )}
        </CardContent>
      </Card>

      <Button variant="outline" className="w-full" onClick={onLogout}>
        退出登录
      </Button>
    </div>
  );
}

function Row({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between border-b border-border/60 py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      {children ?? <span className="font-medium">{value ?? '-'}</span>}
    </div>
  );
}
