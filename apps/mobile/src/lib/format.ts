export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const t = d.getTime();
  if (Number.isNaN(t)) return iso;
  const diffSec = Math.round((Date.now() - t) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return diffSec >= 0 ? '刚刚' : '几秒后';
  if (abs < 90) return diffSec >= 0 ? '1 分钟前' : '1 分钟后';
  if (abs < 60 * 60) {
    const mins = Math.round(abs / 60);
    return diffSec >= 0 ? `${mins} 分钟前` : `${mins} 分钟后`;
  }
  if (abs < 60 * 60 * 24) {
    const hours = Math.round(abs / 3600);
    return diffSec >= 0 ? `${hours} 小时前` : `${hours} 小时后`;
  }
  const days = Math.round(abs / 86400);
  return diffSec >= 0 ? `${days} 天前` : `${days} 天后`;
}
