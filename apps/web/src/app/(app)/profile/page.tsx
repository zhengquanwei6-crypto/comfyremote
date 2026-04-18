'use client';

import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuthStore } from '@/lib/stores/auth-store';
import { formatDateTime } from '@/lib/utils';

export default function ProfilePage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);

  function onLogout() {
    clear();
    router.replace('/login');
  }

  if (!me) {
    return <p className="text-sm text-muted-foreground">Loading profile…</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="text-sm text-muted-foreground">Your ComfyRemote account.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{me.displayName ?? me.email}</CardTitle>
          <CardDescription>{me.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Row label="Role" value={me.role} />
          <Row label="Active" value={me.isActive ? 'Yes' : 'No'} />
          <Row label="Created" value={formatDateTime(me.createdAt)} />
          <Row label="Last login" value={formatDateTime(me.lastLoginAt)} />
          <Button variant="outline" className="mt-4 w-full" onClick={onLogout}>
            Sign out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-border/60 py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
