import type {
  CreateCustomNodeSubmissionDto,
  CustomNodeSubmissionSummary,
  CustomNodeUploadTicket,
  ListCustomNodeSubmissionsResponse,
  PresignCustomNodeUploadDto,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { TextField } from '../components/TextField';
import type { StackScreenProps } from '../navigation';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';

type PickedPackage = {
  uri: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
};

export function CustomNodesScreen(_: StackScreenProps<'CustomNodes'>) {
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();
  const canSubmit = Boolean(me?.capabilities.canSubmitCustomNodes);

  const [name, setName] = React.useState('');
  const [version, setVersion] = React.useState('1.0.0');
  const [description, setDescription] = React.useState('');
  const [dependencyNotes, setDependencyNotes] = React.useState('');
  const [picked, setPicked] = React.useState<PickedPackage | null>(null);

  const submissionsQuery = useQuery({
    queryKey: ['custom-nodes', 'mobile', 'mine'],
    queryFn: () =>
      apiFetch<ListCustomNodeSubmissionsResponse>(
        '/custom-nodes/submissions/me',
        { query: { limit: 50 } },
      ),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!picked) throw new Error('请先选择节点包文件');

      const ticket = await apiFetch<CustomNodeUploadTicket>(
        '/custom-nodes/uploads/presign',
        {
          method: 'POST',
          body: {
            filename: picked.name,
            mimeType: picked.mimeType,
            sizeBytes: picked.sizeBytes,
          } satisfies PresignCustomNodeUploadDto,
        },
      );

      const task = FileSystem.createUploadTask(ticket.uploadUrl, picked.uri, {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: ticket.headers,
      });
      const upload = await task.uploadAsync();
      if (!upload || upload.status < 200 || upload.status >= 300) {
        throw new Error(`上传失败 (${upload?.status ?? 'unknown'})`);
      }

      const body: CreateCustomNodeSubmissionDto = {
        name: name.trim(),
        version: version.trim(),
        description: description.trim() || undefined,
        dependencyNotes: dependencyNotes.trim() || undefined,
        packageFilename: picked.name,
        packageMimeType: picked.mimeType,
        packageSizeBytes: picked.sizeBytes,
        storageKey: ticket.storageKey,
      };

      return apiFetch<CustomNodeSubmissionSummary>(
        '/custom-nodes/submissions',
        { method: 'POST', body },
      );
    },
    onSuccess: (submission) => {
      haptics.success();
      toast.success('申请已提交', `${submission.name} 正在等待管理员审核`);
      setName('');
      setVersion('1.0.0');
      setDescription('');
      setDependencyNotes('');
      setPicked(null);
      queryClient.invalidateQueries({
        queryKey: ['custom-nodes', 'mobile', 'mine'],
      });
    },
    onError: (error) => {
      haptics.error();
      toast.error('提交失败', getErrorMessage(error));
    },
  });

  const submissions = submissionsQuery.data?.items ?? [];
  const canSend =
    canSubmit &&
    Boolean(picked) &&
    Boolean(name.trim()) &&
    Boolean(version.trim()) &&
    !submitMutation.isPending;

  async function pickPackage() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/zip',
          'application/x-zip-compressed',
          'application/gzip',
          'application/x-tar',
          'application/x-7z-compressed',
          'application/octet-stream',
          '*/*',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      let sizeBytes = asset.size ?? 0;
      if (!sizeBytes) {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists && 'size' in info && typeof info.size === 'number') {
          sizeBytes = info.size;
        }
      }
      if (!sizeBytes) throw new Error('无法读取文件大小');

      const filename = asset.name ?? `custom-node-${Date.now()}.zip`;
      const extensionOk = /\.(zip|tar|tgz|tar\.gz|7z)$/i.test(filename);
      if (!extensionOk) {
        throw new Error('仅支持 .zip、.tar、.tgz、.tar.gz、.7z 节点包');
      }

      setPicked({
        uri: asset.uri,
        name: filename,
        mimeType: asset.mimeType ?? inferMimeType(filename),
        sizeBytes,
      });
      if (!name.trim()) {
        setName(filename.replace(/\.(zip|tar|tgz|tar\.gz|7z)$/i, ''));
      }
    } catch (error) {
      toast.error('选择文件失败', getErrorMessage(error));
    }
  }

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={
              submissionsQuery.isFetching && !submissionsQuery.isPending
            }
            onRefresh={() => submissionsQuery.refetch()}
            tintColor={colors.muted}
          />
        }
      >
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.30)', 'rgba(16, 28, 49, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.eyebrow}>受控高阶能力</Text>
          <Text style={styles.heroTitle}>自定义节点申请</Text>
          <Text style={styles.heroDesc}>
            自定义节点会进入 ComfyUI 运行环境，必须先具备付费内测资格，并通过管理员审核后才能上线使用。
          </Text>
          <View style={styles.heroStats}>
            <HeroStat
              label="当前套餐"
              value={me?.planTier === 'PRO_INTERNAL' ? '付费内测' : '免费'}
            />
            <HeroStat label="申请权限" value={canSubmit ? '已开放' : '未开放'} />
          </View>
        </LinearGradient>

        {!canSubmit ? (
          <Card>
            <CardHeader title="权限提示" />
            <CardBody>
              <View style={styles.lockCard}>
                <Ionicons
                  name="lock-closed-outline"
                  size={22}
                  color={colors.warning}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.lockTitle}>免费用户不能上传自定义节点</Text>
                  <Text style={styles.lockText}>
                    你仍然可以使用平台内置工作流和已审核节点。获得付费内测资格后，这里会开放节点包上传申请。
                  </Text>
                </View>
              </View>
            </CardBody>
          </Card>
        ) : (
          <Card>
            <CardHeader title="提交审核申请" />
            <CardBody>
              <TextField
                label="节点名称"
                value={name}
                onChangeText={setName}
                placeholder="例如 Qwen Scene Tools"
              />
              <TextField
                label="版本号"
                value={version}
                onChangeText={setVersion}
                placeholder="1.0.0"
                autoCapitalize="none"
              />
              <FormTextArea
                label="功能说明"
                value={description}
                onChangeText={setDescription}
                placeholder="说明节点用途、适用工作流、为什么需要上线。"
              />
              <FormTextArea
                label="依赖说明"
                value={dependencyNotes}
                onChangeText={setDependencyNotes}
                placeholder="说明 Python 包、自定义依赖、ComfyUI 版本要求。"
              />
              <Pressable
                onPress={pickPackage}
                style={({ pressed }) => [
                  styles.filePicker,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons
                  name="cloud-upload-outline"
                  size={20}
                  color={colors.primary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.fileTitle}>
                    {picked ? picked.name : '选择节点包文件'}
                  </Text>
                  <Text style={styles.fileMeta}>
                    {picked
                      ? `${formatBytes(picked.sizeBytes)} · ${picked.mimeType}`
                      : '支持 .zip、.tar、.tgz、.tar.gz、.7z'}
                  </Text>
                </View>
              </Pressable>

              <View style={styles.reviewHint}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={colors.primary}
                />
                <Text style={styles.reviewHintText}>
                  上传不等于上线。审核通过后默认仅提交者本人和管理员可见，管理员显式共享后才会扩大可见范围。
                </Text>
              </View>

              <Button
                title={submitMutation.isPending ? '提交中...' : '提交审核'}
                loading={submitMutation.isPending}
                disabled={!canSend}
                onPress={() => submitMutation.mutate()}
              />
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title="我的申请记录" />
          <CardBody>
            {submissionsQuery.isPending ? (
              <Text style={styles.hint}>正在加载申请记录...</Text>
            ) : submissions.length === 0 ? (
              <EmptyState
                icon="i"
                title="还没有自定义节点申请"
                description="提交后，你可以在这里查看审核状态、发布时间和审核说明。"
              />
            ) : (
              submissions.map((item) => (
                <SubmissionCard key={item.id} item={item} />
              ))
            )}
          </CardBody>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function FormTextArea({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        multiline
        textAlignVertical="top"
        style={styles.textArea}
      />
    </View>
  );
}

function SubmissionCard({ item }: { item: CustomNodeSubmissionSummary }) {
  const status = statusMeta(item.status);
  return (
    <View style={styles.submissionCard}>
      <View style={styles.submissionHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.submissionTitle}>{item.name}</Text>
          <Text style={styles.submissionMeta}>
            v{item.version} · {item.packageFilename}
          </Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: `${status.color}22` }]}>
          <Text style={[styles.statusText, { color: status.color }]}>
            {status.label}
          </Text>
        </View>
      </View>
      {item.reviewNotes ? (
        <Text style={styles.reviewNotes}>审核说明：{item.reviewNotes}</Text>
      ) : null}
      <View style={styles.submissionFoot}>
        <Text style={styles.submissionMeta}>
          提交 {formatDate(item.createdAt)}
        </Text>
        <Text style={styles.submissionMeta}>
          {item.isShared ? '共享节点' : '私有节点'}
        </Text>
      </View>
    </View>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.heroStat}>
      <Text style={styles.heroStatValue}>{value}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

function statusMeta(status: string): { label: string; color: string } {
  switch (status) {
    case 'PENDING_REVIEW':
      return { label: '待审核', color: colors.warning };
    case 'APPROVED':
      return { label: '已通过', color: colors.primary };
    case 'REJECTED':
      return { label: '已拒绝', color: colors.destructive };
    case 'PUBLISHED':
      return { label: '已上线', color: colors.success };
    case 'DISABLED':
      return { label: '已下线', color: colors.mutedStrong };
    case 'ROLLED_BACK':
      return { label: '已回滚', color: colors.destructive };
    default:
      return { label: status, color: colors.mutedStrong };
  }
}

function inferMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.7z')) return 'application/x-7z-compressed';
  if (lower.endsWith('.tar')) return 'application/x-tar';
  if (lower.endsWith('.tgz') || lower.endsWith('.tar.gz')) {
    return 'application/gzip';
  }
  return 'application/octet-stream';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '未知错误';
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: spacing.md,
  },
  eyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  heroStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 17, 31, 0.34)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  heroStatValue: {
    ...typography.h3,
    color: colors.foreground,
  },
  heroStatLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    marginTop: 2,
  },
  lockCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  lockTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  lockText: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
    marginTop: 4,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  textArea: {
    ...typography.body,
    minHeight: 96,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.foreground,
    backgroundColor: colors.card,
  },
  filePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardAlt,
  },
  fileTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  fileMeta: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  reviewHint: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  reviewHintText: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
    flex: 1,
  },
  hint: {
    ...typography.small,
    color: colors.muted,
  },
  submissionCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  submissionHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  submissionTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  submissionMeta: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  statusText: {
    ...typography.small,
    fontWeight: '700',
  },
  reviewNotes: {
    ...typography.small,
    color: colors.warning,
    lineHeight: 18,
  },
  submissionFoot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  pressed: {
    opacity: 0.86,
  },
});
