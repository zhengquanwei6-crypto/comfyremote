'use client';

import { Bell, Home, List, Shield, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';

import { cn } from '@/lib/utils';
import { useAuthStore } from '@/lib/stores/auth-store';

const baseItems = [
  { href: '/workflows', label: '工作流', icon: Home },
  { href: '/jobs', label: '任务', icon: List },
  { href: '/messages', label: '消息', icon: Bell },
  { href: '/profile', label: '我的', icon: User },
];

const adminItem = { href: '/admin', label: '管理', icon: Shield };

export function BottomNav() {
  const pathname = usePathname() ?? '';
  const me = useAuthStore((s) => s.me);
  const items = me?.role === 'ADMIN' ? [...baseItems, adminItem] : baseItems;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur safe-pb">
      <ul className="mx-auto flex max-w-xl items-stretch">
        {items.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 py-2 text-xs transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
