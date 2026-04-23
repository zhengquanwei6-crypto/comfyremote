'use client';

import type { AdminSystemStats } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { AdminTabs } from '@/components/admin-tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { formatDateTime } from '@/lib/utils';

export default function AdminAiPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const statsQuery = useQuery({
    queryKey: ['admin', 'stats', 'ai'],
    queryFn: () => apiFetch<AdminSystemStats>('/admin/stats'),
    enabled: me?.role === 'ADMIN',
  });

  if (me?.role !== 'ADMIN') return null;

  const ai = statsQuery.data?.ai;

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div>
        <h1 className="text-lg font-semibold">AI 运营看板</h1>
        <p className="text-xs text-muted-foreground">
          查看当前 Provider、模型、调用量、成功率和各类功能的 token 消耗。
        </p>
      </div>

      {statsQuery.isPending && (
        <p className="text-sm text-muted-foreground">加载 AI 统计中...</p>
      )}

      {ai && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard title="当前 Provider" value={ai.provider ?? '-'} />
            <MetricCard title="当前模型" value={ai.model ?? '-'} />
            <MetricCard title="总请求数" value={String(ai.totalRequests)} />
            <MetricCard
              title="成功率"
              value={`${Math.round(ai.successRate * 100)}%`}
            />
            <MetricCard title="总 Tokens" value={String(ai.totalTokens)} />
            <MetricCard title="输入 Tokens" value={String(ai.promptTokens)} />
            <MetricCard
              title="输出 Tokens"
              value={String(ai.completionTokens)}
            />
            <MetricCard
              title="最近使用"
              value={ai.lastUsedAt ? formatDateTime(ai.lastUsedAt) : '-'}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">按功能分布</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>工作流分析</span>
                  <strong>{ai.workflowAnalysisRequests}</strong>
                </div>
                <div className="flex justify-between">
                  <span>提示词优化</span>
                  <strong>{ai.promptAssistRequests}</strong>
                </div>
                <div className="flex justify-between">
                  <span>失败诊断</span>
                  <strong>{ai.diagnoseRequests}</strong>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">稳定性</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>成功请求</span>
                  <strong>{ai.successRequests}</strong>
                </div>
                <div className="flex justify-between">
                  <span>失败请求</span>
                  <strong>{ai.failedRequests}</strong>
                </div>
                <div className="text-xs text-muted-foreground">
                  这块用于判断 Gemini 或其他 LLM Provider 是否真的稳定，以及工作流分析是否值得继续放在付费权益里。
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-lg font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}
