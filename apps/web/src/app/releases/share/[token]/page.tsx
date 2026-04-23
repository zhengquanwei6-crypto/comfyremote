import type { Platform, ShareTokenReleaseResponse } from '@comfyremote/shared';
import { AlertTriangle, Clock, Download, Package } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatBytes, formatDateFull, publicFetch } from '@/lib/public-api';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ token: string }>;
};

export default async function ShareTokenPage({ params }: PageProps) {
  const { token } = await params;

  let data: ShareTokenReleaseResponse | null = null;
  let error: string | null = null;
  try {
    data = await publicFetch<ShareTokenReleaseResponse>(
      `/public/releases/share/${encodeURIComponent(token)}`,
    );
  } catch (err) {
    error = err instanceof Error ? err.message : '此分享链接已失效';
  }

  if (!data) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center space-y-4 px-4 text-center">
        <AlertTriangle className="h-12 w-12 text-destructive" />
        <h1 className="text-xl font-semibold">链接不可用</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" asChild>
          <a href="/releases">浏览所有发布</a>
        </Button>
      </main>
    );
  }

  const { release, shareToken } = data;

  return (
    <main className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:py-10">
        <section className="space-y-2 text-center">
          <Badge variant="secondary" className="text-sm">
            分享发布
          </Badge>
          <h1 className="text-2xl font-bold">{release.title}</h1>
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">v{release.version}</span>
            <span>/</span>
            <span>{formatPlatform(release.platform)}</span>
          </div>
        </section>

        <section className="flex flex-wrap justify-center gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            过期时间 {formatDateFull(shareToken.expiresAt)}
          </div>
          {shareToken.remainingDownloads !== null ? (
            <div className="flex items-center gap-1">
              <Package className="h-3.5 w-3.5" />
              剩余 {shareToken.remainingDownloads} 次下载
            </div>
          ) : null}
        </section>

        <Card className="border-primary/30">
          <CardContent className="space-y-3 py-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Download className="h-4 w-4" />
              下载
            </h2>
            {release.artifacts.length === 0 ? (
              <p className="text-sm text-muted-foreground">暂无可下载文件</p>
            ) : null}
            {release.artifacts.map((artifact) => (
              <a
                key={artifact.id}
                href={artifact.downloadUrl ?? '#'}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-3 rounded-md border p-3 transition-colors hover:bg-muted/30"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Download className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate text-sm font-medium">{artifact.filename}</span>
                </div>
                <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                  {formatBytes(artifact.sizeBytes)}
                </span>
              </a>
            ))}
          </CardContent>
        </Card>

        {release.changelog ? (
          <Card>
            <CardContent className="space-y-2 py-5">
              <h2 className="text-sm font-semibold">更新日志</h2>
              <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/30 p-3 text-sm text-muted-foreground">
                {release.changelog}
              </pre>
            </CardContent>
          </Card>
        ) : null}

        <div className="pt-4 text-center">
          <Button variant="outline" size="sm" asChild>
            <a href="/releases">查看所有发布</a>
          </Button>
        </div>
      </div>
    </main>
  );
}

function formatPlatform(platform: Platform): string {
  const labels: Record<Platform, string> = {
    ANDROID: 'Android',
    WEB: 'Web',
    IOS: 'iOS',
    DESKTOP: '桌面端',
  };
  return labels[platform] ?? platform;
}
