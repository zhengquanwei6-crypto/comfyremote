'use client';

import type { AuthMeResponse } from '@comfyremote/shared';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { BottomNav } from '@/components/bottom-nav';
import { Providers } from '@/components/providers';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.accessToken);
  const setMe = useAuthStore((s) => s.setMe);
  const clear = useAuthStore((s) => s.clear);

  // Redirect to login if no token (after hydrate).
  React.useEffect(() => {
    if (hydrated && !token) router.replace('/login');
  }, [hydrated, token, router]);

  // Revalidate /me on mount; if it fails, redirect to login.
  React.useEffect(() => {
    if (!hydrated || !token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<AuthMeResponse>('/auth/me');
        if (!cancelled) setMe(res.user);
      } catch {
        if (!cancelled) {
          clear();
          router.replace('/login');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, token, setMe, clear, router]);

  if (!hydrated || !token) {
    return (
      <Providers>
        <main className="flex min-h-dvh items-center justify-center">
          <p className="text-sm text-muted-foreground">加载中…</p>
        </main>
      </Providers>
    );
  }

  return (
    <Providers>
      <div className="relative min-h-dvh pb-20">
        <main className="mx-auto w-full max-w-xl px-4 py-4 sm:py-6">{children}</main>
        <BottomNav />
      </div>
    </Providers>
  );
}
