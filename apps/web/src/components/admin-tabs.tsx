'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

const items = [
  { href: '/admin', label: '概览' },
  { href: '/admin/workflows', label: '工作流' },
  { href: '/admin/jobs', label: '任务' },
  { href: '/admin/users', label: '用户' },
  { href: '/admin/custom-nodes', label: '自定义节点' },
  { href: '/admin/messages', label: '消息' },
  { href: '/admin/announcements', label: '公告' },
  { href: '/admin/ai', label: 'AI' },
  { href: '/admin/audit', label: '审计' },
  { href: '/admin/releases', label: '发布' },
];

export function AdminTabs() {
  const pathname = usePathname() ?? '';

  return (
    <div className="-mx-1 flex gap-1 overflow-x-auto border-b pb-3">
      {items.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'shrink-0 rounded-md px-2.5 py-1.5 text-sm transition-colors',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
