'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Providers } from '@/components/providers';
import { useAuthStore } from '@/lib/stores/auth-store';
import LandingPage from './landing/page';

export default function IndexPage() {
  const router = useRouter();
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.accessToken);

  React.useEffect(() => {
    if (hydrated && token) router.replace('/workflows');
  }, [hydrated, token, router]);

  // Still loading auth state
  if (!hydrated) return null;

  // Logged in – will redirect above
  if (token) return null;

  // Not logged in – show landing page
  return (
    <Providers>
      <LandingPage />
    </Providers>
  );
}
