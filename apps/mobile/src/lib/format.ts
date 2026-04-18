/**
 * Formatting helpers shared across screens. Mirrors the Web app's
 * `formatDateTime` / `formatRelativeTime` so UI text stays consistent.
 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const t = d.getTime();
  if (Number.isNaN(t)) return iso;
  const diffSec = Math.round((Date.now() - t) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return diffSec >= 0 ? 'just now' : 'in a few seconds';
  if (abs < 90) return diffSec >= 0 ? '1 min ago' : 'in 1 min';
  if (abs < 60 * 60) return `${Math.round(diffSec / 60)} min ago`;
  if (abs < 60 * 60 * 24) return `${Math.round(diffSec / 3600)} h ago`;
  return `${Math.round(diffSec / 86400)} d ago`;
}
