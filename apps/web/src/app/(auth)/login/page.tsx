'use client';

import type { AuthSessionResponse, LoginDto } from '@comfyremote/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';

const SAVED_EMAIL_KEY = 'comfyremote-saved-email';
const LEGACY_CREDENTIALS_KEY = 'comfyremote-saved-credentials';

function loadSavedEmail(): string | null {
  try {
    // Migration: clear legacy blob that stored passwords in plaintext
    localStorage.removeItem(LEGACY_CREDENTIALS_KEY);
    return localStorage.getItem(SAVED_EMAIL_KEY);
  } catch {
    return null;
  }
}

export default function LoginPage() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const savedEmail = loadSavedEmail();
    if (savedEmail) {
      setEmail(savedEmail);
      setRemember(true);
    }
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const dto: LoginDto = { email, password };
      const res = await apiFetch<AuthSessionResponse>('/auth/login', {
        method: 'POST',
        body: dto,
        anonymous: true,
      });

      if (remember) {
        localStorage.setItem(SAVED_EMAIL_KEY, email);
      } else {
        localStorage.removeItem(SAVED_EMAIL_KEY);
      }

      setSession(res.session, res.user);
      router.replace('/workflows');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">登录</CardTitle>
        <CardDescription>欢迎回到 ComfyRemote</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">账号</Label>
            <Input
              id="email"
              type="text"
              autoComplete="username"
              placeholder="请输入账号"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">密码</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="请输入密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-border"
            />
            记住我
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? '登录中…' : '登录'}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            没有账号？{' '}
            <Link className="text-primary underline-offset-4 hover:underline" href="/register">
              立即注册
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
