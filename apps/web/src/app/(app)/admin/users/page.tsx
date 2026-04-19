'use client';

import type { Me } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const queryClient = useQueryClient();

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => apiFetch<ListUsersResponse>('/admin/users', { query: { limit: 100 } }),
    enabled: me?.role === 'ADMIN',
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      apiFetch<Me>(`/admin/users/${id}`, { method: 'PATCH', body: data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast.success('User updated');
    },
    onError: (err: Error) => {
      toast.error('Update failed', err.message);
    },
  });

  if (me?.role !== 'ADMIN') return null;

  const users = usersQuery.data?.items ?? [];

  return (
    <div className="space-y-4 pb-6">
      <h1 className="text-lg font-semibold">User Management</h1>

      {usersQuery.isPending && (
        <p className="text-sm text-muted-foreground">Loading users…</p>
      )}

      {users.map((user) => (
        <Card key={user.id}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="truncate text-sm">
                {user.displayName || user.email}
              </CardTitle>
              <div className="flex gap-1.5">
                <Badge variant={user.role === 'ADMIN' ? 'default' : 'secondary'}>
                  {user.role}
                </Badge>
                <Badge variant={user.isActive ? 'success' : 'destructive'}>
                  {user.isActive ? 'Active' : 'Disabled'}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground">
            <div className="flex items-center justify-between">
              <span>{user.email}</span>
              <span>Joined {formatDateTime(user.createdAt)}</span>
            </div>
            {user.lastLoginAt && (
              <div className="text-xs">Last login: {formatDateTime(user.lastLoginAt)}</div>
            )}

            {user.id !== me.id && (
              <div className="flex gap-2 pt-1">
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
                      Disable
                    </>
                  ) : (
                    <>
                      <UserCheck className="mr-1 h-3.5 w-3.5" />
                      Enable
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
                      Remove Admin
                    </>
                  ) : (
                    <>
                      <Shield className="mr-1 h-3.5 w-3.5" />
                      Make Admin
                    </>
                  )}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      {usersQuery.isSuccess && users.length === 0 && (
        <p className="text-sm text-muted-foreground">No users found.</p>
      )}
    </div>
  );
}
