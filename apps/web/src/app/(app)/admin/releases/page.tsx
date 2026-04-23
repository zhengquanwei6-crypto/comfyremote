'use client';

import type {
  ListReleasesResponse,
  ReleaseDetail,
  ReleaseSummary,
  ReleaseChannelSummary,
  ArtifactUploadTicket,
  ReleaseArtifactSummary,
  ShareTokenSummary,
} from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Link2,
  Pencil,
  Plus,
  Rocket,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { AdminTabs } from '@/components/admin-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiFetch, putBinary } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { formatDateTime } from '@/lib/utils';

// ─── Helpers ────────────────────────────────────────────

function statusBadge(status: string) {
  switch (status) {
    case 'PUBLISHED':
      return <Badge variant="success">已发布</Badge>;
    case 'DRAFT':
      return <Badge variant="warning">草稿</Badge>;
    case 'ARCHIVED':
      return <Badge variant="secondary">已归档</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

function platformLabel(p: string) {
  const map: Record<string, string> = { ANDROID: '📱 Android', WEB: '🌐 Web', IOS: '🍎 iOS', DESKTOP: '🖥️ Desktop' };
  return map[p] ?? p;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ─── Main Page ──────────────────────────────────────────

export default function AdminReleasesPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [filterPlatform, setFilterPlatform] = React.useState('');
  const [filterStatus, setFilterStatus] = React.useState('');

  // dialogs
  const [createOpen, setCreateOpen] = React.useState(false);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [channelsOpen, setChannelsOpen] = React.useState(false);

  React.useEffect(() => {
    if (me && me.role !== 'ADMIN') router.replace('/workflows');
  }, [me, router]);

  const channelsQuery = useQuery({
    queryKey: ['admin', 'release-channels'],
    queryFn: () => apiFetch<ReleaseChannelSummary[]>('/releases/channels'),
    enabled: me?.role === 'ADMIN',
  });
  const channels = channelsQuery.data ?? [];

  const releasesQuery = useQuery({
    queryKey: ['admin', 'releases', filterPlatform, filterStatus],
    queryFn: () =>
      apiFetch<ListReleasesResponse>('/releases', {
        query: {
          limit: 50,
          ...(filterPlatform ? { platform: filterPlatform } : {}),
          ...(filterStatus ? { status: filterStatus } : {}),
        },
      }),
    enabled: me?.role === 'ADMIN',
  });

  const items = React.useMemo(() => {
    const raw = releasesQuery.data?.items ?? [];
    if (!search.trim()) return raw;
    const q = search.trim().toLowerCase();
    return raw.filter(
      (r) =>
        r.version.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q),
    );
  }, [releasesQuery.data, search]);

  if (me?.role !== 'ADMIN') return null;

  return (
    <div className="space-y-4 pb-6">
      <AdminTabs />

      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">发布管理</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setChannelsOpen(true)}>
            <Settings className="mr-1 h-4 w-4" /> 频道
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> 新建发布
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <select
          className="rounded-md border bg-card px-2 py-1.5 text-sm"
          value={filterPlatform}
          onChange={(e) => setFilterPlatform(e.target.value)}
        >
          <option value="">全部平台</option>
          <option value="ANDROID">Android</option>
          <option value="WEB">Web</option>
          <option value="IOS">iOS</option>
          <option value="DESKTOP">Desktop</option>
        </select>
        <select
          className="rounded-md border bg-card px-2 py-1.5 text-sm"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="">全部状态</option>
          <option value="DRAFT">草稿</option>
          <option value="PUBLISHED">已发布</option>
          <option value="ARCHIVED">已归档</option>
        </select>
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索版本…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9"
          />
        </div>
      </div>

      {releasesQuery.isPending && (
        <p className="text-sm text-muted-foreground">加载发布…</p>
      )}

      {/* Release List */}
      <div className="space-y-3">
        {items.map((r) => (
          <ReleaseCard
            key={r.id}
            release={r}
            onClick={() => setDetailId(r.id)}
          />
        ))}
        {releasesQuery.isSuccess && items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {search ? '没有匹配的发布' : '还没有发布，创建第一个吧！'}
          </p>
        )}
      </div>

      {/* Create Dialog */}
      <CreateReleaseDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        channels={channels}
        onCreated={() => {
          setCreateOpen(false);
          queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] });
        }}
      />

      {/* Channels Dialog */}
      <ChannelManagementDialog
        open={channelsOpen}
        onOpenChange={setChannelsOpen}
        channels={channels}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['admin', 'release-channels'] })}
      />

      {/* Detail Dialog */}
      {detailId && (
        <ReleaseDetailDialog
          releaseId={detailId}
          open={!!detailId}
          onOpenChange={(open) => { if (!open) setDetailId(null); }}
          onChanged={() => queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] })}
        />
      )}
    </div>
  );
}

// ─── Release Card ───────────────────────────────────────

function ReleaseCard({ release, onClick }: { release: ReleaseSummary; onClick: () => void }) {
  return (
    <Card className="cursor-pointer hover:border-primary/50 transition-colors" onClick={onClick}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">
            {release.title}
          </CardTitle>
          <div className="flex gap-1.5 shrink-0">
            {statusBadge(release.status)}
            <Badge variant="secondary">{platformLabel(release.platform)}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0 text-xs text-muted-foreground">
        <div className="flex items-center justify-between">
          <span className="font-mono font-semibold text-foreground">v{release.version}</span>
          <span>{release.channelName ?? 'default'}</span>
        </div>
        <div className="flex items-center justify-between mt-1">
          <span>{release.artifactCount} 个文件 · {release.downloadCount} 次下载</span>
          <span>
            {release.publishedAt
              ? `发布于 ${formatDateTime(release.publishedAt)}`
              : `创建于 ${formatDateTime(release.createdAt)}`}
          </span>
        </div>
        {release.isForced && (
          <Badge variant="destructive" className="mt-1">强制更新</Badge>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Create Release Dialog ──────────────────────────────

function CreateReleaseDialog({
  open,
  onOpenChange,
  channels,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  channels: ReleaseChannelSummary[];
  onCreated: () => void;
}) {
  const [version, setVersion] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [platform, setPlatform] = React.useState('ANDROID');
  const [channelId, setChannelId] = React.useState('');
  const [changelog, setChangelog] = React.useState('');
  const [releaseNotes, setReleaseNotes] = React.useState('');
  const [isForced, setIsForced] = React.useState(false);

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<ReleaseDetail>('/releases', {
        method: 'POST',
        body: {
          version,
          title,
          platform,
          channelId: channelId || undefined,
          changelog: changelog || undefined,
          releaseNotes: releaseNotes || undefined,
          isForced,
        },
      }),
    onSuccess: () => {
      toast.success('发布已创建');
      setVersion('');
      setTitle('');
      setChannelId('');
      setChangelog('');
      setReleaseNotes('');
      setIsForced(false);
      onCreated();
    },
    onError: (err: Error) => toast.error('创建失败', err.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">新建发布</h2>
        <div className="space-y-3">
          <div>
            <Label>版本号 *</Label>
            <Input placeholder="3.2.0" value={version} onChange={(e) => setVersion(e.target.value)} />
          </div>
          <div>
            <Label>标题 *</Label>
            <Input placeholder="v3.2.0 - 新功能" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>平台</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                <option value="ANDROID">Android</option>
                <option value="WEB">Web</option>
                <option value="IOS">iOS</option>
                <option value="DESKTOP">Desktop</option>
              </select>
            </div>
            <div>
              <Label>频道</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
              >
                <option value="">默认</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>{ch.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label>更新日志 (Markdown)</Label>
            <textarea
              className="w-full rounded-md border bg-background px-3 py-2 text-sm min-h-[80px]"
              placeholder="- 修复问题&#10;- 新功能&#10;..."
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
            />
          </div>
          <div>
            <Label>发布说明（可选）</Label>
            <textarea
              className="w-full rounded-md border bg-background px-3 py-2 text-sm min-h-[60px]"
              placeholder="关于此次发布的内部说明..."
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isForced}
              onChange={(e) => setIsForced(e.target.checked)}
              className="rounded"
            />
            强制更新（用户必须更新）
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button
            disabled={!version.trim() || !title.trim() || createMut.isPending}
            onClick={() => createMut.mutate()}
          >
            {createMut.isPending ? '创建中…' : '创建'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ─── Release Detail Dialog ──────────────────────────────

function ReleaseDetailDialog({
  releaseId,
  open,
  onOpenChange,
  onChanged,
}: {
  releaseId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const fileRef = React.useRef<HTMLInputElement>(null);

  // Edit mode state
  const [editing, setEditing] = React.useState(false);
  const [editTitle, setEditTitle] = React.useState('');
  const [editChangelog, setEditChangelog] = React.useState('');
  const [editReleaseNotes, setEditReleaseNotes] = React.useState('');
  const [editIsForced, setEditIsForced] = React.useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'release', releaseId],
    queryFn: () => apiFetch<ReleaseDetail>(`/releases/${releaseId}`),
    enabled: open,
  });

  function startEditing(r: ReleaseDetail) {
    setEditTitle(r.title);
    setEditChangelog(r.changelog ?? '');
    setEditReleaseNotes(r.releaseNotes ?? '');
    setEditIsForced(r.isForced);
    setEditing(true);
  }

  const updateMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<ReleaseDetail>(`/releases/${releaseId}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast.success('发布已更新');
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
      onChanged();
    },
    onError: (err: Error) => toast.error('更新失败', err.message),
  });

  function saveEdits(r: ReleaseDetail) {
    const body: Record<string, unknown> = {};
    if (editTitle !== r.title) body.title = editTitle;
    if (editChangelog !== (r.changelog ?? '')) body.changelog = editChangelog;
    if (editReleaseNotes !== (r.releaseNotes ?? '')) body.releaseNotes = editReleaseNotes;
    if (editIsForced !== r.isForced) body.isForced = editIsForced;
    if (Object.keys(body).length === 0) { setEditing(false); return; }
    updateMut.mutate(body);
  }

  const publishMut = useMutation({
    mutationFn: () => apiFetch<ReleaseDetail>(`/releases/${releaseId}/publish`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('已发布！');
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
      onChanged();
    },
    onError: (err: Error) => toast.error('发布失败', err.message),
  });

  const archiveMut = useMutation({
    mutationFn: () => apiFetch(`/releases/${releaseId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('已归档');
      onOpenChange(false);
      onChanged();
    },
    onError: (err: Error) => toast.error('归档失败', err.message),
  });

  const [uploading, setUploading] = React.useState(false);

  async function handleFileUpload(file: File) {
    setUploading(true);
    try {
      const ticket = await apiFetch<ArtifactUploadTicket>(
        `/releases/${releaseId}/artifacts/presign`,
        {
          method: 'POST',
          body: {
            filename: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
          },
        },
      );

      await putBinary(ticket.uploadUrl, file, ticket.headers);

      await apiFetch<ReleaseArtifactSummary>(
        `/releases/${releaseId}/artifacts/confirm`,
        {
          method: 'POST',
          body: {
            filename: file.name,
            storageKey: ticket.storageKey,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
          },
        },
      );

      toast.success('文件已上传');
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
    } catch (err) {
      toast.error('上传失败', (err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const deleteArtifactMut = useMutation({
    mutationFn: (artifactId: string) =>
      apiFetch(`/releases/${releaseId}/artifacts/${artifactId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
      toast.success('文件已删除');
    },
    onError: (err: Error) => toast.error('删除失败', err.message),
  });

  const shareTokenMut = useMutation({
    mutationFn: (opts: { expiresInHours: number; maxDownloads?: number }) =>
      apiFetch<ShareTokenSummary>(`/releases/${releaseId}/share`, {
        method: 'POST',
        body: opts,
      }),
    onSuccess: (data) => {
      const url = `${window.location.origin}/releases/share/${data.token}`;
      navigator.clipboard.writeText(url).then(() => {
        toast.success('分享链接已复制！');
      }).catch(() => {
        toast.info('分享链接已创建', url);
      });
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
    },
    onError: (err: Error) => toast.error('失败', err.message),
  });

  const revokeTokenMut = useMutation({
    mutationFn: (tokenId: string) =>
      apiFetch(`/releases/${releaseId}/share/${tokenId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'release', releaseId] });
      toast.success('分享链接已撤销');
    },
  });

  const release = detailQuery.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-lg max-h-[85dvh] overflow-y-auto">
      {detailQuery.isPending && (
        <p className="text-sm text-muted-foreground py-8 text-center">加载中…</p>
      )}
      {release && (
        <div className="space-y-5">
          {/* Header */}
          <div>
            <div className="flex items-center gap-2 mb-1">
              {statusBadge(release.status)}
              <Badge variant="secondary">{platformLabel(release.platform)}</Badge>
              {(editing ? editIsForced : release.isForced) && <Badge variant="destructive">强制更新</Badge>}
            </div>
            {editing ? (
              <div className="space-y-2">
                <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="text-lg font-semibold" />
              </div>
            ) : (
              <>
                <h2 className="text-lg font-semibold">{release.title}</h2>
                <p className="text-sm font-mono text-muted-foreground">v{release.version} · {release.channelName ?? 'default'}</p>
              </>
            )}
          </div>

          {/* Changelog */}
          {editing ? (
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-muted-foreground">更新日志</Label>
                <textarea
                  className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm min-h-[80px]"
                  value={editChangelog}
                  onChange={(e) => setEditChangelog(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">发布说明</Label>
                <textarea
                  className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm min-h-[60px]"
                  value={editReleaseNotes}
                  onChange={(e) => setEditReleaseNotes(e.target.value)}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editIsForced}
                  onChange={(e) => setEditIsForced(e.target.checked)}
                  className="rounded"
                />
                强制更新
              </label>
              <div className="flex gap-2">
                <Button size="sm" disabled={!editTitle.trim() || updateMut.isPending} onClick={() => saveEdits(release)}>
                  <Check className="mr-1 h-3.5 w-3.5" />
                  {updateMut.isPending ? '保存中…' : '保存'}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(false)}>取消</Button>
              </div>
            </div>
          ) : (
            <>
              {release.changelog && (
                <div>
                  <Label className="text-xs text-muted-foreground">更新日志</Label>
                  <pre className="mt-1 whitespace-pre-wrap text-sm bg-muted/50 rounded-md p-3 max-h-40 overflow-y-auto">
                    {release.changelog}
                  </pre>
                </div>
              )}
              {release.releaseNotes && (
                <div>
                  <Label className="text-xs text-muted-foreground">发布说明</Label>
                  <pre className="mt-1 whitespace-pre-wrap text-sm bg-muted/50 rounded-md p-3 max-h-28 overflow-y-auto">
                    {release.releaseNotes}
                  </pre>
                </div>
              )}
            </>
          )}

          {/* Actions */}
          {!editing && (
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" size="sm" onClick={() => startEditing(release)}>
                <Pencil className="mr-1 h-3.5 w-3.5" />
                编辑
              </Button>
              {release.status === 'DRAFT' && (
                <Button
                  size="sm"
                  disabled={publishMut.isPending}
                  onClick={() => publishMut.mutate()}
                >
                  <Rocket className="mr-1 h-3.5 w-3.5" />
                  {publishMut.isPending ? '发布中…' : '发布'}
                </Button>
              )}
              {release.status !== 'ARCHIVED' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={archiveMut.isPending}
                  onClick={() => archiveMut.mutate()}
                >
                  <Archive className="mr-1 h-3.5 w-3.5" />
                  归档
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={shareTokenMut.isPending}
                onClick={() => shareTokenMut.mutate({ expiresInHours: 168 })}
              >
                <Link2 className="mr-1 h-3.5 w-3.5" />
                分享链接
              </Button>
            </div>
          )}

          {/* Artifacts */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <Label className="text-xs text-muted-foreground">
                文件 ({release.artifacts.length})
              </Label>
              <Button
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                <FileUp className="mr-1 h-3.5 w-3.5" />
                {uploading ? '上传中…' : '上传'}
              </Button>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f);
                  e.target.value = '';
                }}
              />
            </div>
            {release.artifacts.length === 0 && (
              <p className="text-xs text-muted-foreground">还没有上传文件</p>
            )}
            <div className="space-y-2">
              {release.artifacts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-md border p-2 text-sm"
                >
                  <div className="truncate">
                    <span className="font-medium">{a.filename}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{formatBytes(a.sizeBytes)}</span>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {a.downloadUrl && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={a.downloadUrl} target="_blank" rel="noreferrer">
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deleteArtifactMut.isPending}
                      onClick={() => deleteArtifactMut.mutate(a.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Share Tokens */}
          {release.shareTokens.length > 0 && (
            <div>
              <Label className="text-xs text-muted-foreground">
                分享链接 ({release.shareTokens.length})
              </Label>
              <div className="mt-2 space-y-2">
                {release.shareTokens.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-md border p-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={t.isActive ? 'success' : 'secondary'} className="text-[10px] px-1.5">
                          {t.isActive ? '有效' : '已过期'}
                        </Badge>
                        <span className="font-mono truncate">{t.token}</span>
                      </div>
                      <div className="text-muted-foreground">
                        {t.downloadCount}{t.maxDownloads ? `/${t.maxDownloads}` : ''} 次下载
                        · 过期时间 {formatDateTime(t.expiresAt)}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const url = `${window.location.origin}/releases/share/${t.token}`;
                          navigator.clipboard.writeText(url);
                          toast.success('链接已复制！');
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      {t.isActive && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={revokeTokenMut.isPending}
                          onClick={() => revokeTokenMut.mutate(t.id)}
                        >
                          <X className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Stats */}
          <div className="text-xs text-muted-foreground border-t pt-3">
            <p>总下载次数: {release.downloadCount}</p>
            <p>创建时间: {formatDateTime(release.createdAt)}</p>
            {release.publishedAt && <p>发布时间: {formatDateTime(release.publishedAt)}</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ─── Channel Management Dialog ───────────────────────────

function ChannelManagementDialog({
  open,
  onOpenChange,
  channels,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  channels: ReleaseChannelSummary[];
  onChanged: () => void;
}) {
  const [newName, setNewName] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<ReleaseChannelSummary>('/releases/channels', {
        method: 'POST',
        body: { name: newName, description: newDesc || undefined },
      }),
    onSuccess: () => {
      toast.success('频道已创建');
      setNewName('');
      setNewDesc('');
      onChanged();
    },
    onError: (err: Error) => toast.error('失败', err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/releases/channels/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('频道已删除');
      onChanged();
    },
    onError: (err: Error) => toast.error('失败', err.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">发布频道</h2>
        <p className="text-xs text-muted-foreground">
          频道用于区分不同的发布轨道（如 stable、beta、nightly）
        </p>

        {channels.length === 0 && (
          <p className="text-sm text-muted-foreground">还没有频道，所有发布使用默认频道。</p>
        )}

        <div className="space-y-2">
          {channels.map((ch) => (
            <div key={ch.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
              <div>
                <span className="font-medium">{ch.name}</span>
                {ch.isDefault && <Badge variant="secondary" className="ml-2 text-[10px]">默认</Badge>}
                {ch.description && <p className="text-xs text-muted-foreground mt-0.5">{ch.description}</p>}
              </div>
              {!ch.isDefault && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={deleteMut.isPending}
                  onClick={() => deleteMut.mutate(ch.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="border-t pt-3 space-y-2">
          <Label className="text-xs text-muted-foreground">新建频道</Label>
          <Input
            placeholder="频道名称（小写英文、连字符）"
            value={newName}
            onChange={(e) => setNewName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
          />
          <Input
            placeholder="描述（可选）"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!newName.trim() || createMut.isPending}
            onClick={() => createMut.mutate()}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            {createMut.isPending ? '创建中…' : '添加频道'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
