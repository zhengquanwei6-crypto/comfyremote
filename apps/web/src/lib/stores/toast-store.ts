import { create } from 'zustand';

export type ToastVariant = 'default' | 'success' | 'error';

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
  /** milliseconds. 0 = sticky. */
  durationMs: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, 'id' | 'variant' | 'durationMs'> & {
    variant?: ToastVariant;
    durationMs?: number;
  }) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => {
    const id = nextId++;
    const item: ToastItem = {
      id,
      title: t.title,
      description: t.description,
      variant: t.variant ?? 'default',
      durationMs: t.durationMs ?? 4000,
    };
    set((s) => ({ toasts: [...s.toasts, item] }));
    if (item.durationMs > 0) {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
      }, item.durationMs);
    }
    return id;
  },
  dismiss: (id) =>
    set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
  clear: () => set({ toasts: [] }),
}));

/**
 * Stable helpers so callers don't have to subscribe to the whole store.
 * `toast.success(...)` / `toast.error(...)` can be called from anywhere,
 * including non-React code (e.g. inside fetch handlers).
 */
export const toast = {
  push: (opts: Parameters<ToastState['push']>[0]) =>
    useToastStore.getState().push(opts),
  success: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'success' }),
  error: (title: string, description?: string) =>
    useToastStore
      .getState()
      .push({ title, description, variant: 'error', durationMs: 6000 }),
  info: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'default' }),
};
