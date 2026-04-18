'use client';

import type { JobStatus, JobSummary, ListJobsResponse } from '@comfyremote/shared';
import { JOB_STATUSES } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { formatRelativeTime } from '@/lib/utils';

const STATUS_VARIANT: Record<
  JobStatus,
  'default' | 'secondary' | 'destructive' | 'success' | 'warning' | 'outline'
> = {
  QUEUED: 'secondary',
  RUNNING: 'warning',
  SUCCEEDED: 'success',
  FAILED: 'destructive',
  CANCELLED: 'outline',
};

type FilterKey = 'ALL' | 'ACTIVE' | JobStatus;

/**
 * Status filter pills displayed above the job list. "Active" groups
 * QUEUED + RUNNING so the user sees in-flight work in one tap.
 */
const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: JOB_STATUSES.SUCCEEDED, label: 'Succeeded' },
  { key: JOB_STATUSES.FAILED, label: 'Failed' },
  { key: JOB_STATUSES.CANCELLED, label: 'Cancelled' },
];

function matchesFilter(job: JobSummary, filter: FilterKey): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'ACTIVE')
    return job.status === JOB_STATUSES.QUEUED || job.status === JOB_STATUSES.RUNNING;
  return job.status === filter;
}

export default function JobsListPage() {
  const [filter, setFilter] = React.useState<FilterKey>('ALL');

  const query = useQuery({
    queryKey: ['jobs'],
    queryFn: () =>
      apiFetch<ListJobsResponse>('/jobs', { query: { limit: 50 } }),
    refetchInterval: 5_000,
  });

  const items = query.data?.items ?? [];
  // Bucket counts drive the little number next to each pill. Keep ALL and
  // ACTIVE computed client-side so they stay in sync with the current page.
  const counts: Record<FilterKey, number> = React.useMemo(() => {
    const c: Record<FilterKey, number> = {
      ALL: items.length,
      ACTIVE: 0,
      QUEUED: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    for (const j of items) {
      c[j.status] += 1;
      if (j.status === 'QUEUED' || j.status === 'RUNNING') c.ACTIVE += 1;
    }
    return c;
  }, [items]);

  const visible = items.filter((j) => matchesFilter(j, filter));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Jobs</h1>
        <p className="text-sm text-muted-foreground">Your recent runs.</p>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {FILTERS.map((f) => {
          const active = f.key === filter;
          const count = counts[f.key];
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              {f.label}
              <span
                className={cn(
                  'rounded-full px-1.5 text-[10px] font-semibold tabular-nums',
                  active ? 'bg-primary-foreground/20' : 'bg-muted',
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {query.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {query.isError && (
        <p className="text-sm text-destructive">Failed to load jobs.</p>
      )}

      <div className="space-y-3">
        {visible.map((job) => (
          <Link key={job.id} href={`/jobs/${job.id}`}>
            <Card className="hover:border-primary/50 transition-colors">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base font-mono">
                    {job.id.slice(0, 12)}…
                  </CardTitle>
                  <Badge variant={STATUS_VARIANT[job.status]}>{job.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0 text-xs text-muted-foreground">
                <div>Workflow v{job.workflowVersion} · {formatRelativeTime(job.createdAt)}</div>
                {job.status === 'RUNNING' && (
                  <div className="mt-1">Progress: {Math.round(job.progress * 100)}%</div>
                )}
                {job.error && (
                  <div className="mt-1 text-destructive">
                    Error: {job.error.length > 100 ? `${job.error.slice(0, 100)}…` : job.error}
                  </div>
                )}
              </CardContent>
            </Card>
          </Link>
        ))}
        {query.data && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {filter === 'ALL'
              ? 'No jobs yet. Submit one from the Workflows tab.'
              : `No ${filter.toLowerCase()} jobs.`}
          </p>
        )}
      </div>
    </div>
  );
}
