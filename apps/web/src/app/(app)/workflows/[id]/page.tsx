'use client';

import type { JobDetail, WorkflowTemplateDetail } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { WorkflowForm } from '@/components/workflow-form';
import { apiFetch } from '@/lib/api-client';

export default function WorkflowDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const searchParams = useSearchParams();
  // `?from=<jobId>` — used by the Resubmit button on a finished job to
  // carry scalar parameter values (prompt, seed, steps, …) over to this
  // form. Asset-typed fields are deliberately NOT prefilled.
  const fromJobId = searchParams.get('from');

  const query = useQuery({
    queryKey: ['workflow', id],
    queryFn: () => apiFetch<WorkflowTemplateDetail>(`/workflows/${id}`),
    enabled: Boolean(id),
  });

  const fromJobQuery = useQuery({
    queryKey: ['job', fromJobId],
    queryFn: () => apiFetch<JobDetail>(`/jobs/${fromJobId}`),
    enabled: Boolean(fromJobId),
  });

  // Don't render the form until both the template and (if requested) the
  // source job have arrived — otherwise the form mounts with defaults and
  // the prefilled values flash in afterward.
  const ready =
    Boolean(query.data) && (!fromJobId || Boolean(fromJobQuery.data));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button asChild variant="ghost" size="sm">
          <Link href="/workflows">← Back</Link>
        </Button>
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {query.isError && (
        <p className="text-sm text-destructive">Failed to load workflow.</p>
      )}

      {query.data && (
        <>
          <div>
            <h1 className="text-2xl font-semibold">{query.data.name}</h1>
            {query.data.description && (
              <p className="text-sm text-muted-foreground">{query.data.description}</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Version {query.data.version}
            </p>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Parameters</CardTitle>
            </CardHeader>
            <CardContent>
              {ready ? (
                <WorkflowForm
                  template={query.data}
                  initialValues={fromJobQuery.data?.params}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Loading previous job…</p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
