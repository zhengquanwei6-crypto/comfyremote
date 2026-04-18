'use client';

import type { ListWorkflowTemplatesResponse } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';

export default function WorkflowsListPage() {
  const query = useQuery({
    queryKey: ['workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 50 },
      }),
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
          <Link key={wf.id} href={`/workflows/${wf.id}`}>
            <Card className="hover:border-primary/50 transition-colors">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{wf.name}</CardTitle>
                  <Badge variant="secondary">v{wf.version}</Badge>
                </div>
                {wf.description && (
                  <CardDescription>{wf.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0 text-xs text-muted-foreground">
                Updated {new Date(wf.updatedAt).toLocaleString()}
              </CardContent>
            </Card>
          </Link>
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
