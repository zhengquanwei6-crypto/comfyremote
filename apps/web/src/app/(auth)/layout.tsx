'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Providers } from '@/components/providers';
import { useAuthStore } from '@/lib/stores/auth-store';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.accessToken);

  React.useEffect(() => {
    if (hydrated && token) router.replace('/workflows');
  }, [hydrated, token, router]);

  return (
    <Providers>
      <main className="flex min-h-dvh flex-col items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </Providers>
  );
}
