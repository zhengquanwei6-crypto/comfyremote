'use client';

import type { Asset } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import { ImageOff } from 'lucide-react';
import * as React from 'react';

import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';

interface AssetThumbProps {
  assetId: string;
  label?: string;
  onClick?: () => void;
  className?: string;
}

/**
 * Square thumbnail for an Asset. Fetches the asset detail (and its
 * presigned download URL) on mount and renders the image once available.
 * Used in both "Inputs" and "Outputs" lists on the job detail page.
 */
export function AssetThumb({ assetId, label, onClick, className }: AssetThumbProps) {
  const q = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
  });

  const Root: React.ElementType = onClick ? 'button' : 'div';
  const rootProps = onClick
    ? { type: 'button' as const, onClick }
    : {};

  const containerCls = cn(
    'group relative aspect-square w-full overflow-hidden rounded-md border bg-muted',
    onClick && 'cursor-zoom-in transition-transform active:scale-[0.98]',
    className,
  );

  if (q.isPending) {
    return <div className={cn(containerCls, 'animate-pulse')} />;
  }
  if (q.isError || !q.data?.downloadUrl) {
    return (
      <div className={cn(containerCls, 'flex items-center justify-center')}>
        <ImageOff className="h-6 w-6 text-muted-foreground" />
      </div>
    );
  }

  return (
    <Root {...rootProps} className={containerCls}>
      <img
        src={q.data.downloadUrl}
        alt={label ?? assetId}
        className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
        draggable={false}
      />
      {label && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[11px] font-medium text-white">
          {label}
        </div>
      )}
    </Root>
  );
}
