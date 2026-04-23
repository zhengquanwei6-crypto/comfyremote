'use client';

import type {
  AnnouncementSummary,
  InboxMessageSummary,
  ListAnnouncementsResponse,
  ListMessagesResponse,
} from '@comfyremote/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, ExternalLink, Pin } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

function messageTypeLabel(type: string): string {
  switch (type) {
    case 'CUSTOM_NODE_REVIEW':
      return '节点审核';
    case 'CUSTOM_NODE_PUBLISHED':
      return '节点发布';
    case 'CUSTOM_NODE_DISABLED':
      return '节点下线';
    case 'RELEASE_UPDATE':
      return '版本更新';
    case 'MAINTENANCE':
      return '维护通知';
    case 'BILLING':
      return '账单';
    case 'ADMIN':
      return '运营消息';
    default:
      return '系统消息';
  }
}

function announcementVariant(type: string): 'default' | 'secondary' | 'destructive' | 'success' | 'warning' {
  if (type === 'IMPORTANT') return 'destructive';
  if (type === 'WARNING') return 'warning';
  if (type === 'UPDATE') return 'success';
  return 'secondary';
}

export default function MessagesPage() {
  const queryClient = useQueryClient();

  const messagesQuery = useQuery({
    queryKey: ['messages', 'mine'],
    queryFn: () =>
      apiFetch<ListMessagesResponse>('/messages', {
        query: { limit: 50 },
      }),
  });

  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'active', 'WEB'],
    queryFn: () =>
      apiFetch<ListAnnouncementsResponse>('/announcements/active', {
        query: { limit: 20, platform: 'WEB' },
      }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch<InboxMessageSummary>(`/messages/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', 'mine'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/messages/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', 'mine'] });
    },
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) => apiFetch<AnnouncementSummary>(`/announcements/${id}/ack`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements', 'active', 'WEB'] });
    },
  });

  const messages = messagesQuery.data?.items ?? [];
  const announcements = announcementsQuery.data?.items ?? [];
  const unreadCount = messagesQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">消息中心</h1>
          <p className="text-sm text-muted-foreground">查看公告、审核结果和系统通知。</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={unreadCount === 0 || markAllReadMutation.isPending}
          onClick={() => markAllReadMutation.mutate()}
        >
          <CheckCheck className="mr-1 h-4 w-4" />
          全部已读
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">当前公告</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {announcementsQuery.isPending && (
            <p className="text-sm text-muted-foreground">正在加载公告...</p>
          )}
          {announcements.map((announcement) => (
            <AnnouncementCard
              key={announcement.id}
              announcement={announcement}
              onAck={() => ackMutation.mutate(announcement.id)}
              acking={ackMutation.isPending}
            />
          ))}
          {announcementsQuery.isSuccess && announcements.length === 0 && (
            <p className="text-sm text-muted-foreground">当前没有生效中的公告。</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base">站内消息</CardTitle>
            <Badge variant={unreadCount > 0 ? 'warning' : 'secondary'}>
              未读 {unreadCount}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {messagesQuery.isPending && (
            <p className="text-sm text-muted-foreground">正在加载消息...</p>
          )}
          {messages.map((message) => (
            <button
              key={message.id}
              type="button"
              onClick={() => {
                if (!message.isRead) markReadMutation.mutate(message.id);
              }}
              className={`w-full rounded-md border p-3 text-left transition-colors ${
                message.isRead ? 'bg-muted/20' : 'border-primary/40 bg-primary/5'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">{message.title}</span>
                    {!message.isRead && <Badge variant="warning">未读</Badge>}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {messageTypeLabel(message.type)} · {formatDateTime(message.createdAt)}
                  </div>
                </div>
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                {message.content}
              </p>
              {message.linkUrl && (
                <div className="mt-3">
                  <Link
                    href={message.linkUrl}
                    className="inline-flex items-center text-xs text-primary hover:underline"
                  >
                    打开相关页面
                    <ExternalLink className="ml-1 h-3 w-3" />
                  </Link>
                </div>
              )}
            </button>
          ))}
          {messagesQuery.isSuccess && messages.length === 0 && (
            <p className="text-sm text-muted-foreground">还没有任何站内消息。</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AnnouncementCard({
  announcement,
  onAck,
  acking,
}: {
  announcement: AnnouncementSummary;
  onAck: () => void;
  acking: boolean;
}) {
  const acknowledged = Boolean(announcement.acknowledgedAt);
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {announcement.isPinned && <Pin className="h-3.5 w-3.5 text-primary" />}
            <span className="font-medium text-foreground">{announcement.title}</span>
            <Badge variant={announcementVariant(announcement.type)}>
              {announcement.type}
            </Badge>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            生效于 {formatDateTime(announcement.startsAt)}
            {announcement.endsAt ? ` · 截止 ${formatDateTime(announcement.endsAt)}` : ''}
          </div>
        </div>
        {announcement.requiresAck && (
          <Button
            variant="outline"
            size="sm"
            disabled={acknowledged || acking}
            onClick={onAck}
          >
            {acknowledged ? '已确认' : '确认'}
          </Button>
        )}
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
        {announcement.content}
      </p>
      {announcement.linkUrl && (
        <div className="mt-3">
          <Link href={announcement.linkUrl} className="inline-flex items-center text-xs text-primary hover:underline">
            打开相关页面
            <ExternalLink className="ml-1 h-3 w-3" />
          </Link>
        </div>
      )}
    </div>
  );
}
