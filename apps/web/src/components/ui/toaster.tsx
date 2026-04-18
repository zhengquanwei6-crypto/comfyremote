'use client';

import { CheckCircle2, Info, XCircle } from 'lucide-react';
import * as React from 'react';

import { cn } from '@/lib/utils';
import { useToastStore } from '@/lib/stores/toast-store';

const VARIANT_CLASS: Record<string, string> = {
  default: 'bg-card border-border text-foreground',
  success: 'bg-emerald-950 border-emerald-700 text-emerald-50',
  error: 'bg-red-950 border-red-700 text-red-50',
};

const VARIANT_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  default: Info,
  success: CheckCircle2,
  error: XCircle,
};

/**
 * Top-of-viewport toast stack. Notifications enter from the top and
 * auto-dismiss based on `durationMs` (default 4s). Rendered once near the
 * root of the provider tree.
 */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => {
        const Icon = VARIANT_ICON[t.variant] ?? Info;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismiss(t.id)}
            className={cn(
              'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border p-3 text-left text-sm shadow-lg backdrop-blur animate-in slide-in-from-top-2 fade-in duration-200',
              VARIANT_CLASS[t.variant] ?? VARIANT_CLASS.default,
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0 opacity-90" />
            <div className="min-w-0 flex-1">
              <div className="font-medium leading-tight">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 text-xs opacity-90">{t.description}</div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
