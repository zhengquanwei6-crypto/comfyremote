'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';

import { useAuthStore } from '@/lib/stores/auth-store';

export default function IndexPage() {
  const router = useRouter();
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.accessToken);

  React.useEffect(() => {
    if (!hydrated) return;
    if (token) {
      router.replace('/workflows');
    } else {
      router.replace('/login');
    }
  }, [hydrated, token, router]);

  return (
    <main className="flex min-h-dvh items-center justify-center">
      <div className="text-sm text-muted-foreground">Loading…</div>
    </main>
  );
}
