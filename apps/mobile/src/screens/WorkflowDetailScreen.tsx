import type { JobDetail, WorkflowTemplateDetail } from '@comfyremote/shared';
import { ROLES } from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, CardBody, CardHeader } from '../components/Card';
import { WorkflowForm } from '../components/WorkflowForm';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { useAuthStore } from '../lib/stores/auth-store';
import { toast } from '../lib/stores/toast-store';
import { colors, spacing, typography } from '../theme';
import type { StackScreenProps } from '../navigation';

/**
 * Workflow detail + submit form. When arrived via `Resubmit` we receive
 * `fromJobId` in route params and pre-populate the form with that job's
 * scalar values (asset fields still require a fresh upload).
 */
export function WorkflowDetailScreen({
  route,
  navigation,
}: StackScreenProps<'WorkflowDetail'>) {
  const { workflowId, fromJobId } = route.params;
  const me = useAuthStore((s) => s.me);
  const queryClient = useQueryClient();

  const tplQuery = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () =>
      apiFetch<WorkflowTemplateDetail>(`/workflows/${workflowId}`),
  });

  const jobQuery = useQuery({
    queryKey: ['job', fromJobId],
    queryFn: () => apiFetch<JobDetail>(`/jobs/${fromJobId}`),
    enabled: Boolean(fromJobId),
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiFetch<void>(`/workflows/${workflowId}`, { method: 'DELETE' }),
    onSuccess: () => {
      haptics.success();
      toast.success('工作流已删除');
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      navigation.goBack();
    },
    onError: (err: unknown) => {
      haptics.error();
      toast.error(
        '删除失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  // Author (or any admin) may deactivate this template. We show the
  // trash icon in the header card so it's discoverable without taking
  // up vertical space above the form.
  const canDelete = Boolean(
    me &&
      tplQuery.data &&
      (me.role === ROLES.ADMIN || tplQuery.data.createdById === me.id),
  );

  function confirmDelete() {
    if (!tplQuery.data) return;
    Alert.alert(
      '删除工作流？',
      `「${tplQuery.data.name}」将被停用，已提交的任务不受影响。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => deleteMutation.mutate(),
        },
      ],
    );
  }

  // Defer mounting the form until both queries have resolved so prefill
  // values don't flash in after the form renders with defaults.
  const ready =
    Boolean(tplQuery.data) && (!fromJobId || Boolean(jobQuery.data));

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {tplQuery.isPending && (
          <Text style={styles.loading}>加载中…</Text>
        )}
        {tplQuery.isError && (
          <Text style={styles.error}>无法加载工作流。</Text>
        )}

        {tplQuery.data && (
          <>
            <View style={styles.titleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{tplQuery.data.name}</Text>
                {tplQuery.data.description ? (
                  <Text style={styles.desc}>{tplQuery.data.description}</Text>
                ) : null}
                <Text style={styles.version}>版本 {tplQuery.data.version}</Text>
              </View>
              {canDelete ? (
                <Pressable
                  onPress={() => {
                    haptics.medium();
                    confirmDelete();
                  }}
                  hitSlop={10}
                  disabled={deleteMutation.isPending}
                  style={({ pressed }) => [
                    styles.deleteBtn,
                    pressed && styles.deleteBtnPressed,
                    deleteMutation.isPending && styles.deleteBtnDisabled,
                  ]}
                  accessibilityLabel="删除工作流"
                >
                  <Ionicons
                    name="trash-outline"
                    size={18}
                    color={colors.destructive}
                  />
                </Pressable>
              ) : null}
            </View>

            <Card>
              <CardHeader title="参数" />
              <CardBody>
                {ready ? (
                  <WorkflowForm
                    template={tplQuery.data}
                    initialValues={jobQuery.data?.params}
                    onSubmitted={(job) => {
                      // Replace so the user can't accidentally go back to
                      // the form after a successful submit.
                      navigation.replace('JobDetail', { jobId: job.id });
                    }}
                  />
                ) : (
                  <Text style={styles.loading}>载入先前任务中…</Text>
                )}
              </CardBody>
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  deleteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.destructive,
    backgroundColor: colors.destructiveBg,
  },
  deleteBtnPressed: {
    opacity: 0.7,
  },
  deleteBtnDisabled: {
    opacity: 0.4,
  },
  title: {
    ...typography.h2,
    color: colors.foreground,
  },
  desc: {
    ...typography.small,
    color: colors.muted,
    marginTop: 4,
  },
  version: {
    ...typography.small,
    color: colors.muted,
    marginTop: 4,
    fontFamily: 'Courier',
  },
  loading: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  error: {
    ...typography.body,
    color: colors.destructive,
    textAlign: 'center',
  },
});
