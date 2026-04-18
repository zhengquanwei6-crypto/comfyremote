'use client';

import { X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/utils';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * When true, use the full viewport for immersive media (e.g. the output
   * image viewer). When false, a centered card dialog is rendered.
   */
  fullscreen?: boolean;
  className?: string;
  children: React.ReactNode;
  /**
   * Hide the default close button. Useful when the content renders its own.
   */
  hideClose?: boolean;
  /** Accessible label for the close button. */
  closeLabel?: string;
}

/**
 * Dependency-free modal dialog built on a portal. Dismissable via
 * backdrop click, Escape key, or the close button. Traps background
 * scroll while open.
 */
export function Dialog({
  open,
  onOpenChange,
  fullscreen,
  className,
  children,
  hideClose,
  closeLabel = 'Close',
}: DialogProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  if (!mounted || !open) return null;

  return createPortal(
    <div
      aria-modal="true"
      role="dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div
        className={cn(
          fullscreen
            ? 'relative flex h-dvh w-full items-center justify-center'
            : 'relative mx-4 w-full max-w-md rounded-lg border bg-card p-5 shadow-xl',
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideClose && (
          <button
            type="button"
            aria-label={closeLabel}
            onClick={() => onOpenChange(false)}
            className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur hover:bg-black/60"
          >
            <X className="h-5 w-5" />
          </button>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}
