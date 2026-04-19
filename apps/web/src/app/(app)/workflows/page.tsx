'use client';

import type { ListWorkflowTemplatesResponse, WorkflowTemplateSummary } from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';

export default function WorkflowsListPage() {
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 50 },
      }),
  });

  const shareMutation = useMutation({
    mutationFn: ({ id, isShared }: { id: string; isShared: boolean }) =>
      apiFetch<WorkflowTemplateSummary>(`/workflows/${id}`, {
        method: 'PATCH',
        body: { isShared },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      toast.success('Sharing updated');
    },
    onError: (err: Error) => toast.error('Failed', err.message),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Workflows</h1>
        <p className="text-sm text-muted-foreground">
          Pick a template to submit a job.
        </p>
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {query.isError && (
        <p className="text-sm text-destructive">
          Failed to load workflows.
        </p>
      )}

      <div className="space-y-3">
        {query.data?.items.map((wf) => (
          <Card key={wf.id} className="hover:border-primary/50 transition-colors">
            <Link href={`/workflows/${wf.id}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{wf.name}</CardTitle>
                  <div className="flex gap-1.5">
                    {wf.isShared && <Badge variant="default">Shared</Badge>}
                    <Badge variant="secondary">v{wf.version}</Badge>
                  </div>
                </div>
                {wf.description && (
                  <CardDescription>{wf.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0 text-xs text-muted-foreground">
                Updated {new Date(wf.updatedAt).toLocaleString()}
              </CardContent>
            </Link>
            {me?.role === 'ADMIN' && (
              <CardContent className="pt-0 pb-3">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={shareMutation.isPending}
                  onClick={(e) => {
                    e.preventDefault();
                    shareMutation.mutate({ id: wf.id, isShared: !wf.isShared });
                  }}
                >
                  <Share2 className="mr-1 h-3.5 w-3.5" />
                  {wf.isShared ? 'Unshare' : 'Share to all'}
                </Button>
              </CardContent>
            )}
          </Card>
        ))}
        {query.data && query.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No workflows yet. Ask an admin to create one.
          </p>
        )}
      </div>
    </div>
  );
}
