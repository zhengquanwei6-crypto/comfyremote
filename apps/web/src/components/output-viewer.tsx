'use client';

import type { Asset } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api-client';
import { toast } from '@/lib/stores/toast-store';
import { cn } from '@/lib/utils';

interface OutputViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assetIds: string[];
  initialIndex: number;
}

/**
 * Full-screen swipeable image viewer for a job's output assets.
 * - Arrow keys (← →) navigate between outputs.
 * - Horizontal swipe on touch devices navigates.
 * - Download button triggers a browser download using the presigned URL.
 */
export function OutputViewer({
  open,
  onOpenChange,
  assetIds,
  initialIndex,
}: OutputViewerProps) {
  const [index, setIndex] = React.useState(initialIndex);

  React.useEffect(() => {
    setIndex(initialIndex);
  }, [initialIndex, open]);

  const total = assetIds.length;
  const canPrev = index > 0;
  const canNext = index < total - 1;

  const goPrev = React.useCallback(() => {
    setIndex((i) => (i > 0 ? i - 1 : i));
  }, []);
  const goNext = React.useCallback(() => {
    setIndex((i) => (i < total - 1 ? i + 1 : i));
  }, [total]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, goPrev, goNext]);

  const touchStartX = React.useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartX.current;
    touchStartX.current = null;
    if (start == null) return;
    const end = e.changedTouches[0]?.clientX ?? start;
    const dx = end - start;
    if (Math.abs(dx) < 48) return;
    if (dx > 0) goPrev();
    else goNext();
  };

  const currentAssetId = assetIds[index];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} fullscreen>
      <div
        className="relative flex h-full w-full items-center justify-center"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {currentAssetId && (
          <ViewerImage key={currentAssetId} assetId={currentAssetId} />
        )}

        {total > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous"
              disabled={!canPrev}
              onClick={goPrev}
              className={cn(
                'absolute left-2 top-1/2 -translate-y-1/2 inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition-opacity',
                !canPrev && 'opacity-30',
              )}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label="Next"
              disabled={!canNext}
              onClick={goNext}
              className={cn(
                'absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition-opacity',
                !canNext && 'opacity-30',
              )}
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {total > 1 && (
            <div className="pointer-events-auto rounded-full bg-black/50 px-3 py-1 text-xs text-white backdrop-blur">
              {index + 1} / {total}
            </div>
          )}
          {currentAssetId && (
            <DownloadButton assetId={currentAssetId} />
          )}
        </div>
      </div>
    </Dialog>
  );
}

function ViewerImage({ assetId }: { assetId: string }) {
  const q = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
  });
  if (q.isPending || !q.data?.downloadUrl) {
    return <div className="h-2/3 w-2/3 animate-pulse rounded-md bg-muted" />;
  }
  return (
    <img
      src={q.data.downloadUrl}
      alt={assetId}
      className="max-h-[calc(100dvh-4rem)] max-w-full select-none object-contain"
      draggable={false}
    />
  );
}

function DownloadButton({ assetId }: { assetId: string }) {
  const q = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
  });
  const [saving, setSaving] = React.useState(false);

  async function onClick() {
    if (!q.data?.downloadUrl) return;
    setSaving(true);
    try {
      const res = await fetch(q.data.downloadUrl);
      if (!res.ok) throw new Error(`${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedFilename(q.data, blob.type);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Downloaded', a.download);
    } catch (err) {
      toast.error('Download failed', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      onClick={onClick}
      disabled={!q.data?.downloadUrl || saving}
      className="pointer-events-auto"
    >
      <Download className="mr-1.5 h-4 w-4" />
      {saving ? 'Saving…' : 'Download'}
    </Button>
  );
}

function suggestedFilename(asset: Asset, contentType: string): string {
  // `Asset` in the shared contract has no client-visible filename; derive
  // one from the storage key (keeps any subfolder-stripped basename) and
  // fall back to id + content-type extension.
  const fromKey = asset.storageKey.split('/').pop();
  if (fromKey && /\.[a-z0-9]+$/i.test(fromKey)) return fromKey;
  const ext =
    (asset.mimeType || contentType).split('/')[1]?.split(';')[0] || 'bin';
  return `${asset.id}.${ext}`;
}
