import type {
  AdminSystemStats,
  AiEntitlementResponse,
  AiModelId,
  AuditLogSummary,
  BillingOrderSummary,
  CustomNodeSubmissionSummary,
  InboxMessageSummary,
  JobSummary,
  ListAnnouncementsResponse,
  ListAuditLogsResponse,
  ListBillingOrdersResponse,
  ListCustomNodeSubmissionsResponse,
  ListJobsResponse,
  ListMessagesResponse,
  ListReleasesResponse,
  ListUsersResponse,
  ListWorkflowTemplatesResponse,
  Me,
  ReleaseSummary,
  WorkflowTemplateSummary,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { TextField } from '../components/TextField';
import { ApiError, apiFetch } from '../lib/api-client';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type AdminTab =
  | 'overview'
  | 'ai'
  | 'jobs'
  | 'workflows'
  | 'users'
  | 'nodes'
  | 'announcements'
  | 'messages'
  | 'releases'
  | 'billing'
  | 'audit';

const TABS: Array<{
  key: AdminTab;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}> = [
  { key: 'overview', label: '总览', icon: 'speedometer-outline' },
  { key: 'ai', label: 'AI', icon: 'sparkles-outline' },
  { key: 'jobs', label: '任务', icon: 'play-circle-outline' },
  { key: 'workflows', label: '工作流', icon: 'git-network-outline' },
  { key: 'users', label: '用户', icon: 'people-outline' },
  { key: 'nodes', label: '节点审核', icon: 'extension-puzzle-outline' },
  { key: 'announcements', label: '公告', icon: 'megaphone-outline' },
  { key: 'messages', label: '消息', icon: 'mail-outline' },
  { key: 'releases', label: '发布', icon: 'rocket-outline' },
  { key: 'billing', label: '充值单', icon: 'card-outline' },
  { key: 'audit', label: '审计', icon: 'document-text-outline' },
];

export function AdminScreen() {
  const me = useAuthStore((s) => s.me);
  const [tab, setTab] = React.useState<AdminTab>('overview');

  if (me?.role !== 'ADMIN') {
    return (
      <SafeAreaView style={styles.root} edges={['bottom']}>
        <EmptyState
          icon="lock-closed-outline"
          title="没有管理员权限"
          description="请使用管理员账号登录后再进入移动端后台。"
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabScroller}
        contentContainerStyle={styles.tabRow}
      >
        {TABS.map((item) => (
          <TabButton
            key={item.key}
            label={item.label}
            icon={item.icon}
            active={tab === item.key}
            onPress={() => setTab(item.key)}
          />
        ))}
      </ScrollView>
      {tab === 'overview' ? (
        <OverviewPanel />
      ) : tab === 'ai' ? (
        <AiPanel />
      ) : tab === 'jobs' ? (
        <JobsPanel />
      ) : tab === 'workflows' ? (
        <WorkflowsPanel />
      ) : tab === 'users' ? (
        <UsersPanel />
      ) : tab === 'nodes' ? (
        <NodesPanel />
      ) : tab === 'announcements' ? (
        <AnnouncementsPanel />
      ) : tab === 'messages' ? (
        <MessagesPanel />
      ) : tab === 'releases' ? (
        <ReleasesPanel />
      ) : tab === 'billing' ? (
        <BillingPanel />
      ) : (
        <AuditPanel />
      )}
    </SafeAreaView>
  );
}

function OverviewPanel() {
  const statsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => apiFetch<AdminSystemStats>('/admin/stats'),
  });
  const stats = statsQuery.data;
  return (
    <PanelScroll onRefresh={() => statsQuery.refetch()} refreshing={statsQuery.isFetching}>
      <LinearGradient
        colors={['rgba(91,124,255,0.28)', 'rgba(13,28,50,0.96)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Text style={styles.eyebrow}>移动管理后台</Text>
        <Text style={styles.heroTitle}>内测运营总览</Text>
        <Text style={styles.heroDesc}>
          手机端后台覆盖 Web 后台核心能力，可在移动端快速处理任务、用户、AI、发布、节点审核和运营通知。
        </Text>
        <View style={styles.metricRow}>
          <HeroMetric label="用户" value={String(stats?.users.total ?? 0)} />
          <HeroMetric label="任务" value={String(stats?.jobs.total ?? 0)} />
          <HeroMetric label="成功率" value={`${Math.round((stats?.jobs.successRate ?? 0) * 100)}%`} />
        </View>
      </LinearGradient>
      <Card>
        <CardHeader title="系统状态" />
        <CardBody>
          <InfoRow label="ComfyUI" value={stats?.comfy.status === 'up' ? '在线' : `离线 ${stats?.comfy.error ?? ''}`} />
          <InfoRow label="队列等待" value={String(stats?.queue.waiting ?? 0)} />
          <InfoRow label="当前发布" value={stats?.release.version ?? '-'} />
          <InfoRow label="AI 调用" value={String(stats?.ai.totalRequests ?? 0)} />
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function AiPanel() {
  const queryClient = useQueryClient();
  const aiQuery = useQuery({
    queryKey: ['ai', 'entitlement', 'admin'],
    queryFn: () => apiFetch<AiEntitlementResponse>('/ai/entitlement'),
  });
  const statsQuery = useQuery({
    queryKey: ['admin', 'stats', 'ai'],
    queryFn: () => apiFetch<AdminSystemStats>('/admin/stats'),
  });
  const updateMutation = useMutation({
    mutationFn: (defaultModelId: AiModelId) =>
      apiFetch<AiEntitlementResponse>('/ai/settings', {
        method: 'PATCH',
        body: { defaultModelId },
      }),
    onSuccess: (data) => {
      toast.success('默认 AI 模型已更新');
      queryClient.setQueryData(['ai', 'entitlement', 'admin'], data);
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
    onError: (error) => toast.error('模型切换失败', getErrorMessage(error)),
  });
  const stats = statsQuery.data?.ai;
  const ai = aiQuery.data;
  return (
    <PanelScroll
      refreshing={aiQuery.isFetching || statsQuery.isFetching}
      onRefresh={() => {
        aiQuery.refetch();
        statsQuery.refetch();
      }}
    >
      <Card>
        <CardHeader title="AI 成本与额度" />
        <CardBody>
          <MetricGrid
            items={[
              { label: '总调用', value: String(stats?.totalRequests ?? 0) },
              { label: '成功率', value: `${Math.round((stats?.successRate ?? 0) * 100)}%` },
              { label: '总 tokens', value: formatNumber(stats?.totalTokens ?? 0) },
              { label: '今日剩余', value: String(ai?.quota.dailyRequestsRemaining ?? 0) },
            ]}
          />
          <InfoRow label="Provider" value={stats?.provider ?? '-'} />
          <InfoRow label="当前模型" value={ai?.selectedModelId ?? stats?.model ?? '-'} />
          <InfoRow label="最近使用" value={formatDate(stats?.lastUsedAt)} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="固定模型白名单" />
        <CardBody>
          {ai?.models.map((model) => {
            const selected = ai.selectedModelId === model.id;
            return (
              <View key={model.id} style={[styles.itemCard, selected && styles.itemCardActive]}>
                <View style={styles.itemTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{model.label}</Text>
                    <Text style={styles.itemMeta}>{model.id}</Text>
                  </View>
                  <StatusBadge label={selected ? '默认' : model.tier === 'ADMIN' ? '管理员' : '付费'} tone={selected ? 'success' : 'neutral'} />
                </View>
                <Text style={styles.itemDesc}>{model.description}</Text>
                <Button
                  title="设为默认"
                  size="sm"
                  variant={selected ? 'ghost' : 'secondary'}
                  disabled={selected}
                  loading={updateMutation.isPending && updateMutation.variables === model.id}
                  onPress={() => updateMutation.mutate(model.id)}
                />
              </View>
            );
          })}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function JobsPanel() {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<string>('ALL');
  const jobsQuery = useQuery({
    queryKey: ['admin', 'jobs', status],
    queryFn: () =>
      apiFetch<ListJobsResponse>('/admin/jobs', {
        query: { limit: 50, ...(status !== 'ALL' ? { status } : {}) },
      }),
  });
  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/jobs/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('任务已取消');
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    },
    onError: (error) => toast.error('取消失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={jobsQuery.isFetching} onRefresh={() => jobsQuery.refetch()}>
      <Card>
        <CardHeader title="全站任务筛选" />
        <CardBody>
          <FilterPills value={status} options={['ALL', 'QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED']} onChange={setStatus} />
          {(jobsQuery.data?.items ?? []).map((job) => (
            <JobRow
              key={job.id}
              job={job}
              onCancel={() => cancelMutation.mutate(job.id)}
              cancelling={cancelMutation.isPending && cancelMutation.variables === job.id}
            />
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function WorkflowsPanel() {
  const queryClient = useQueryClient();
  const workflowsQuery = useQuery({
    queryKey: ['admin', 'workflows'],
    queryFn: () => apiFetch<ListWorkflowTemplatesResponse>('/workflows', { query: { includeInactive: true, limit: 80 } }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<WorkflowTemplateSummary> }) =>
      apiFetch(`/workflows/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast.success('工作流已更新');
      queryClient.invalidateQueries({ queryKey: ['admin', 'workflows'] });
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (error) => toast.error('操作失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={workflowsQuery.isFetching} onRefresh={() => workflowsQuery.refetch()}>
      <Card>
        <CardHeader title="工作流上下架" />
        <CardBody>
          {(workflowsQuery.data?.items ?? []).map((workflow) => (
            <View key={workflow.id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{workflow.name}</Text>
                  <Text style={styles.itemMeta}>v{workflow.version} · {workflow.usage.totalJobs} 次运行 · 成功率 {Math.round(workflow.usage.successRate * 100)}%</Text>
                </View>
                <StatusBadge label={workflow.isActive ? '上架' : '下架'} tone={workflow.isActive ? 'success' : 'danger'} />
              </View>
              <View style={styles.actionRow}>
                <Button title={workflow.isActive ? '下架' : '上架'} size="sm" variant="secondary" onPress={() => updateMutation.mutate({ id: workflow.id, body: { isActive: !workflow.isActive } })} />
                <Button title={workflow.isShared ? '取消共享' : '设为共享'} size="sm" variant="ghost" onPress={() => updateMutation.mutate({ id: workflow.id, body: { isShared: !workflow.isShared } })} />
              </View>
            </View>
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function UsersPanel() {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const usersQuery = useQuery({
    queryKey: ['admin', 'users', search],
    queryFn: () => apiFetch<ListUsersResponse>('/admin/users', { query: { limit: 80, ...(search.trim() ? { search: search.trim() } : {}) } }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Me> }) =>
      apiFetch<Me>(`/admin/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast.success('用户已更新');
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error) => toast.error('更新失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={usersQuery.isFetching} onRefresh={() => usersQuery.refetch()}>
      <Card>
        <CardHeader title="用户管理" />
        <CardBody>
          <TextField label="搜索" value={search} onChangeText={setSearch} placeholder="邮箱或昵称" />
          {(usersQuery.data?.items ?? []).map((user) => (
            <View key={user.id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{user.displayName ?? user.email}</Text>
                  <Text style={styles.itemMeta}>{user.email} · {user.role} · {user.planTier}</Text>
                </View>
                <StatusBadge label={user.isActive ? '启用' : '禁用'} tone={user.isActive ? 'success' : 'danger'} />
              </View>
              <View style={styles.actionRow}>
                <Button title={user.isActive ? '禁用' : '启用'} size="sm" variant="secondary" onPress={() => updateMutation.mutate({ id: user.id, body: { isActive: !user.isActive } })} />
                <Button title={user.role === 'ADMIN' ? '设为用户' : '设为管理员'} size="sm" variant="ghost" onPress={() => updateMutation.mutate({ id: user.id, body: { role: user.role === 'ADMIN' ? 'USER' : 'ADMIN' } })} />
              </View>
            </View>
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function NodesPanel() {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<string>('PENDING_REVIEW');
  const nodesQuery = useQuery({
    queryKey: ['admin', 'custom-nodes', status],
    queryFn: () => apiFetch<ListCustomNodeSubmissionsResponse>('/admin/custom-nodes', { query: { limit: 50, ...(status !== 'ALL' ? { status } : {}) } }),
  });
  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' | 'publish' | 'disable' }) => {
      if (action === 'approve') return apiFetch(`/admin/custom-nodes/${id}/review`, { method: 'PATCH', body: { decision: 'APPROVED', reviewNotes: '移动端审核通过' } });
      if (action === 'reject') return apiFetch(`/admin/custom-nodes/${id}/review`, { method: 'PATCH', body: { decision: 'REJECTED', reviewNotes: '移动端审核拒绝' } });
      if (action === 'publish') return apiFetch(`/admin/custom-nodes/${id}/publish`, { method: 'PATCH', body: { isShared: false } });
      return apiFetch(`/admin/custom-nodes/${id}/disable`, { method: 'PATCH', body: { targetStatus: 'DISABLED', reason: '移动端下线' } });
    },
    onSuccess: () => {
      toast.success('节点状态已更新');
      queryClient.invalidateQueries({ queryKey: ['admin', 'custom-nodes'] });
    },
    onError: (error) => toast.error('操作失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={nodesQuery.isFetching} onRefresh={() => nodesQuery.refetch()}>
      <Card>
        <CardHeader title="自定义节点审核" />
        <CardBody>
          <FilterPills value={status} options={['ALL', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'PUBLISHED', 'DISABLED']} onChange={setStatus} />
          {(nodesQuery.data?.items ?? []).map((node) => (
            <NodeRow key={node.id} node={node} onAction={(action) => actionMutation.mutate({ id: node.id, action })} loading={actionMutation.isPending && actionMutation.variables?.id === node.id} />
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function AnnouncementsPanel() {
  const queryClient = useQueryClient();
  const [title, setTitle] = React.useState('');
  const [content, setContent] = React.useState('');
  const query = useQuery({
    queryKey: ['admin', 'announcements'],
    queryFn: () => apiFetch<ListAnnouncementsResponse>('/admin/announcements', { query: { limit: 50 } }),
  });
  const create = useMutation({
    mutationFn: () => apiFetch('/admin/announcements', { method: 'POST', body: { title: title.trim(), content: content.trim(), type: 'INFO', platform: 'ANDROID', isPinned: true } }),
    onSuccess: () => {
      toast.success('公告已发布');
      setTitle('');
      setContent('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
    onError: (error) => toast.error('发布失败', getErrorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/announcements/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] }),
  });
  return (
    <PanelScroll refreshing={query.isFetching} onRefresh={() => query.refetch()}>
      <Card>
        <CardHeader title="发布公告" />
        <CardBody>
          <TextField label="标题" value={title} onChangeText={setTitle} placeholder="例如：今晚 22:00 维护" />
          <TextField label="内容" value={content} onChangeText={setContent} multiline placeholder="公告正文" />
          <Button title="发布 Android 置顶公告" disabled={!title.trim() || !content.trim()} loading={create.isPending} onPress={() => create.mutate()} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="公告列表" />
        <CardBody>
          {(query.data?.items ?? []).map((item) => (
            <View key={item.id} style={styles.itemCard}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={styles.itemDesc}>{item.content}</Text>
              <Text style={styles.itemMeta}>{item.type} · {item.platform ?? '全平台'} · {formatDate(item.startsAt)}</Text>
              <Button title="删除" size="sm" variant="ghost" onPress={() => remove.mutate(item.id)} />
            </View>
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function MessagesPanel() {
  const queryClient = useQueryClient();
  const [title, setTitle] = React.useState('');
  const [content, setContent] = React.useState('');
  const query = useQuery({
    queryKey: ['admin', 'messages'],
    queryFn: () => apiFetch<ListMessagesResponse>('/admin/messages', { query: { limit: 50 } }),
  });
  const create = useMutation({
    mutationFn: () => apiFetch('/admin/messages', { method: 'POST', body: { audience: 'ALL', type: 'ADMIN', title: title.trim(), content: content.trim() } }),
    onSuccess: () => {
      toast.success('消息已发送');
      setTitle('');
      setContent('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'messages'] });
      queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
    onError: (error) => toast.error('发送失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={query.isFetching} onRefresh={() => query.refetch()}>
      <Card>
        <CardHeader title="发送全员消息" />
        <CardBody>
          <TextField label="标题" value={title} onChangeText={setTitle} placeholder="消息标题" />
          <TextField label="内容" value={content} onChangeText={setContent} multiline placeholder="消息内容" />
          <Button title="发送给全部用户" disabled={!title.trim() || !content.trim()} loading={create.isPending} onPress={() => create.mutate()} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="最近消息" />
        <CardBody>
          {(query.data?.items ?? []).map((item) => <MessageRow key={item.id} item={item} />)}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function ReleasesPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'releases'],
    queryFn: () => apiFetch<ListReleasesResponse>('/releases', { query: { limit: 50 } }),
  });
  const publish = useMutation({
    mutationFn: (id: string) => apiFetch(`/releases/${id}/publish`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('版本已发布');
      queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] });
    },
    onError: (error) => toast.error('发布失败', getErrorMessage(error)),
  });
  return (
    <PanelScroll refreshing={query.isFetching} onRefresh={() => query.refetch()}>
      <Card>
        <CardHeader title="版本发布" />
        <CardBody>
          {(query.data?.items ?? []).map((release) => (
            <View key={release.id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{release.title}</Text>
                  <Text style={styles.itemMeta}>v{release.version} · {release.platform} · APK {release.artifactCount} · 下载 {release.downloadCount}</Text>
                </View>
                <StatusBadge label={release.status} tone={release.status === 'PUBLISHED' ? 'success' : 'warning'} />
              </View>
              {release.status === 'DRAFT' ? (
                <Button title="发布" size="sm" loading={publish.isPending && publish.variables === release.id} onPress={() => publish.mutate(release.id)} />
              ) : null}
            </View>
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function BillingPanel() {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<string>('PENDING');
  const query = useQuery({
    queryKey: ['admin', 'billing', status],
    queryFn: () => apiFetch<ListBillingOrdersResponse>('/admin/billing/orders', { query: { limit: 50, status } }),
  });
  const confirm = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/billing/orders/${id}/confirm`, { method: 'POST', body: { notes: '移动端确认到账' } }),
    onSuccess: () => {
      toast.success('充值单已确认');
      queryClient.invalidateQueries({ queryKey: ['admin', 'billing'] });
    },
    onError: (error) => toast.error('确认失败', getErrorMessage(error)),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/billing/orders/${id}/cancel`, { method: 'POST', body: { reason: '移动端取消充值单' } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'billing'] }),
  });
  return (
    <PanelScroll refreshing={query.isFetching} onRefresh={() => query.refetch()}>
      <Card>
        <CardHeader title="充值单审核" />
        <CardBody>
          <FilterPills value={status} options={['PENDING', 'PAID', 'CANCELLED']} onChange={setStatus} />
          {(query.data?.items ?? []).map((order) => (
            <BillingRow key={order.id} order={order} onConfirm={() => confirm.mutate(order.id)} onCancel={() => cancel.mutate(order.id)} loading={(confirm.isPending && confirm.variables === order.id) || (cancel.isPending && cancel.variables === order.id)} />
          ))}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function AuditPanel() {
  const [action, setAction] = React.useState('');
  const query = useQuery({
    queryKey: ['admin', 'audit', action],
    queryFn: () => apiFetch<ListAuditLogsResponse>('/admin/audit-logs', { query: { limit: 50, ...(action.trim() ? { action: action.trim() } : {}) } }),
  });
  return (
    <PanelScroll refreshing={query.isFetching} onRefresh={() => query.refetch()}>
      <Card>
        <CardHeader title="审计日志" />
        <CardBody>
          <TextField label="动作筛选" value={action} onChangeText={setAction} placeholder="release.publish / admin.user.update" />
          {(query.data?.items ?? []).map((item) => <AuditRow key={item.id} item={item} />)}
        </CardBody>
      </Card>
    </PanelScroll>
  );
}

function PanelScroll({
  children,
  refreshing,
  onRefresh,
}: {
  children: React.ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
    >
      {children}
    </ScrollView>
  );
}

function TabButton({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.tabButton, active && styles.tabButtonActive]}>
      <Ionicons name={icon} size={16} color={active ? colors.primaryForeground : colors.muted} />
      <Text style={[styles.tabButtonText, active && styles.tabButtonTextActive]}>{label}</Text>
    </Pressable>
  );
}

function HeroMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.heroMetric}>
      <Text style={styles.heroMetricValue}>{value}</Text>
      <Text style={styles.heroMetricLabel}>{label}</Text>
    </View>
  );
}

function MetricGrid({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <View style={styles.metricGrid}>
      {items.map((item) => (
        <View key={item.label} style={styles.metricCard}>
          <Text style={styles.metricValue}>{item.value}</Text>
          <Text style={styles.metricLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

function FilterPills({ value, options, onChange }: { value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <View style={styles.pillRow}>
      {options.map((item) => (
        <Pressable key={item} onPress={() => onChange(item)} style={[styles.pill, value === item && styles.pillActive]}>
          <Text style={[styles.pillText, value === item && styles.pillTextActive]}>{item}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '-'}</Text>
    </View>
  );
}

function JobRow({ job, onCancel, cancelling }: { job: JobSummary; onCancel: () => void; cancelling: boolean }) {
  const live = job.status === 'QUEUED' || job.status === 'RUNNING';
  return (
    <View style={styles.itemCard}>
      <View style={styles.itemTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>任务 {shortId(job.id)}</Text>
          <Text style={styles.itemMeta}>{job.userEmail ?? job.userId} · {Math.round(job.progress * 100)}% · {formatDate(job.createdAt)}</Text>
        </View>
        <StatusBadge label={job.status} tone={job.status === 'FAILED' ? 'danger' : job.status === 'SUCCEEDED' ? 'success' : 'warning'} />
      </View>
      {live ? <Button title="取消任务" size="sm" variant="destructive" loading={cancelling} onPress={onCancel} /> : null}
    </View>
  );
}

function NodeRow({ node, onAction, loading }: { node: CustomNodeSubmissionSummary; onAction: (action: 'approve' | 'reject' | 'publish' | 'disable') => void; loading: boolean }) {
  return (
    <View style={styles.itemCard}>
      <View style={styles.itemTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>{node.name}</Text>
          <Text style={styles.itemMeta}>v{node.version} · {node.submitterEmail ?? node.submitterId}</Text>
        </View>
        <StatusBadge label={node.status} tone={node.status === 'PUBLISHED' ? 'success' : node.status === 'REJECTED' || node.status === 'DISABLED' ? 'danger' : 'warning'} />
      </View>
      <Text style={styles.itemDesc}>{node.description ?? '暂无说明'}</Text>
      <View style={styles.actionRow}>
        {node.status === 'PENDING_REVIEW' ? (
          <>
            <Button title="通过" size="sm" loading={loading} onPress={() => onAction('approve')} />
            <Button title="拒绝" size="sm" variant="ghost" loading={loading} onPress={() => onAction('reject')} />
          </>
        ) : null}
        {node.status === 'APPROVED' ? <Button title="上线" size="sm" loading={loading} onPress={() => onAction('publish')} /> : null}
        {node.status === 'PUBLISHED' ? <Button title="下线" size="sm" variant="destructive" loading={loading} onPress={() => onAction('disable')} /> : null}
      </View>
    </View>
  );
}

function MessageRow({ item }: { item: InboxMessageSummary }) {
  return (
    <View style={styles.itemCard}>
      <Text style={styles.itemTitle}>{item.title}</Text>
      <Text style={styles.itemDesc}>{item.content}</Text>
      <Text style={styles.itemMeta}>{item.userEmail ?? item.userId} · {item.type} · {item.isRead ? '已读' : '未读'} · {formatDate(item.createdAt)}</Text>
    </View>
  );
}

function BillingRow({ order, onConfirm, onCancel, loading }: { order: BillingOrderSummary; onConfirm: () => void; onCancel: () => void; loading: boolean }) {
  return (
    <View style={styles.itemCard}>
      <View style={styles.itemTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>{order.title}</Text>
          <Text style={styles.itemMeta}>{order.userDisplayName ?? order.userEmail ?? order.userId}</Text>
        </View>
        <StatusBadge label={order.status} tone={order.status === 'PAID' ? 'success' : order.status === 'PENDING' ? 'warning' : 'danger'} />
      </View>
      <Text style={styles.itemDesc}>{order.currency} {(order.amountCents / 100).toFixed(2)} · {formatDate(order.createdAt)}</Text>
      {order.status === 'PENDING' ? (
        <View style={styles.actionRow}>
          <Button title="确认到账" size="sm" loading={loading} onPress={() => Alert.alert('确认到账', `确认通过 ${order.title} 吗？`, [{ text: '取消', style: 'cancel' }, { text: '确认', onPress: onConfirm }])} />
          <Button title="取消" size="sm" variant="ghost" loading={loading} onPress={onCancel} />
        </View>
      ) : null}
    </View>
  );
}

function AuditRow({ item }: { item: AuditLogSummary }) {
  return (
    <View style={styles.itemCard}>
      <Text style={styles.itemTitle}>{item.action}</Text>
      <Text style={styles.itemMeta}>{item.targetType ?? 'system'} · {item.targetId ?? '-'} · {item.userId ?? 'anonymous'}</Text>
      <Text style={styles.itemMeta}>{formatDate(item.createdAt)}</Text>
    </View>
  );
}

function StatusBadge({ label, tone }: { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }) {
  const color = tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : tone === 'danger' ? colors.destructive : colors.mutedStrong;
  return (
    <View style={[styles.statusBadge, { backgroundColor: `${color}22` }]}>
      <Text style={[styles.statusBadgeText, { color }]}>{label}</Text>
    </View>
  );
}

function shortId(id: string): string {
  return id.length > 10 ? id.slice(0, 8) : id;
}

function formatDate(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function formatNumber(value: number): string {
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '未知错误';
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  tabScroller: { maxHeight: 64 },
  tabRow: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tabButtonActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabButtonText: { ...typography.small, color: colors.muted, fontWeight: '800' },
  tabButtonTextActive: { color: colors.primaryForeground },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  eyebrow: { ...typography.small, color: colors.primaryForeground, fontWeight: '800' },
  heroTitle: { ...typography.h2, color: colors.foreground },
  heroDesc: { ...typography.small, color: colors.mutedStrong, lineHeight: 18 },
  metricRow: { flexDirection: 'row', gap: spacing.sm },
  heroMetric: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
  },
  heroMetricValue: { ...typography.h3, color: colors.foreground, fontWeight: '800' },
  heroMetricLabel: { ...typography.small, color: colors.mutedStrong, marginTop: 2 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricCard: {
    minWidth: '47%',
    flexGrow: 1,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  metricValue: { ...typography.h3, color: colors.foreground },
  metricLabel: { ...typography.small, color: colors.muted, marginTop: 2 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { ...typography.small, color: colors.mutedStrong, fontWeight: '800' },
  pillTextActive: { color: colors.primaryForeground },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoLabel: { ...typography.body, color: colors.muted },
  infoValue: { ...typography.small, color: colors.foreground, flex: 1, textAlign: 'right' },
  itemCard: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  itemCardActive: { borderColor: colors.primary, backgroundColor: 'rgba(91, 124, 255, 0.13)' },
  itemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  itemTitle: { ...typography.body, color: colors.foreground, fontWeight: '800' },
  itemMeta: { ...typography.small, color: colors.muted, lineHeight: 18 },
  itemDesc: { ...typography.small, color: colors.mutedStrong, lineHeight: 18 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  statusBadge: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.full },
  statusBadgeText: { ...typography.small, fontWeight: '800' },
});
