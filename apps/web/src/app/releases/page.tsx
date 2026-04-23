import type {
  ListPublicReleasesResponse,
  Platform,
  PublicReleaseSummary,
} from '@comfyremote/shared';
import { ChevronDown, Download, Globe, MonitorDown, Smartphone } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes, formatDate, publicFetch } from '@/lib/public-api';

export const dynamic = 'force-dynamic';

const PLATFORMS: Array<{ key: '' | Platform; label: string; icon: typeof Smartphone | typeof Globe | typeof MonitorDown | null }> = [
  { key: '', label: '全部', icon: null },
  { key: 'ANDROID', label: 'Android', icon: Smartphone },
  { key: 'WEB', label: 'Web', icon: Globe },
  { key: 'DESKTOP', label: '桌面端', icon: MonitorDown },
];

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function PublicReleasesPage({ searchParams }: PageProps) {
  const params = (await searchParams) ?? {};
  const platform = normalizePlatform(params.platform);
  const query = `/public/releases?limit=30${platform ? `&platform=${platform}` : ''}`;

  let releases: PublicReleaseSummary[] = [];
  let error: string | null = null;
  try {
    const data = await publicFetch<ListPublicReleasesResponse>(query);
    releases = data.items;
  } catch (err) {
    error = err instanceof Error ? err.message : '发布信息暂时不可用';
  }

  const latest = releases[0] ?? null;

  return (
    <main className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-6 sm:py-10">
        <section className="space-y-3 text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">ComfyRemote</h1>
          <p className="text-lg text-muted-foreground">下载最新内测版本</p>
          {latest ? (
            <div className="inline-flex items-center gap-2">
              <Badge variant="success" className="px-3 py-1 text-sm">
                v{latest.version}
              </Badge>
              {latest.publishedAt ? (
                <span className="text-sm text-muted-foreground">{formatDate(latest.publishedAt)}</span>
              ) : null}
            </div>
          ) : null}
        </section>

        {latest && latest.artifacts.length > 0 ? (
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="space-y-4 py-6">
              <div className="text-center">
                <h2 className="mb-1 text-xl font-semibold">{latest.title}</h2>
                <p className="text-sm text-muted-foreground">
                  最新 {formatPlatform(latest.platform)} 版本
                </p>
              </div>
              <div className="flex flex-col items-center gap-2">
                {latest.artifacts.map((artifact) => (
                  <Button key={artifact.id} size="lg" className="w-full max-w-xs" asChild>
                    <a href={artifact.downloadUrl ?? '#'} target="_blank" rel="noreferrer">
                      <Download className="mr-2 h-5 w-5" />
                      <span className="truncate">{artifact.filename}</span>
                      <span className="ml-2 shrink-0 text-xs opacity-70">
                        ({formatBytes(artifact.sizeBytes)})
                      </span>
                    </a>
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        ) : null}

        <nav className="flex justify-center gap-2" aria-label="版本平台筛选">
          {PLATFORMS.map((item) => {
            const Icon = item.icon;
            const href = item.key ? `/releases?platform=${item.key}` : '/releases';
            return (
              <Button key={item.key || 'all'} variant={platform === item.key ? 'default' : 'outline'} size="sm" asChild>
                <a href={href}>
                  {Icon ? <Icon className="mr-1 h-4 w-4" /> : null}
                  {item.label}
                </a>
              </Button>
            );
          })}
        </nav>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">所有版本</h2>
          {error ? (
            <Card>
              <CardContent className="py-6 text-center text-sm text-destructive">{error}</CardContent>
            </Card>
          ) : null}
          {!error && releases.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">还没有已发布的版本</p>
          ) : null}
          {releases.map((release) => (
            <ReleaseCard key={release.id} release={release} />
          ))}
        </section>
      </div>
    </main>
  );
}

function ReleaseCard({ release }: { release: PublicReleaseSummary }) {
  return (
    <Card>
      <details>
        <summary className="list-none cursor-pointer">
          <CardHeader className="pb-2 transition-colors hover:bg-muted/30">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="truncate text-sm font-medium">{release.title}</CardTitle>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono text-foreground">v{release.version}</span>
                  <span>{formatPlatform(release.platform)}</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {release.publishedAt ? (
                  <span className="hidden text-xs text-muted-foreground sm:inline">{formatDate(release.publishedAt)}</span>
                ) : null}
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </div>
            </div>
          </CardHeader>
        </summary>
        <CardContent className="space-y-3 border-t pt-3">
          {release.changelog ? (
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/30 p-3 text-sm text-muted-foreground">
              {release.changelog}
            </pre>
          ) : null}
          {release.artifacts.length > 0 ? (
            <div className="space-y-2">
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
                  <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(artifact.sizeBytes)}</span>
                </a>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">暂无可下载文件</p>
          )}
        </CardContent>
      </details>
    </Card>
  );
}

function normalizePlatform(value: string | string[] | undefined): '' | Platform {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'ANDROID' || raw === 'WEB' || raw === 'IOS' || raw === 'DESKTOP') return raw;
  return '';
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
