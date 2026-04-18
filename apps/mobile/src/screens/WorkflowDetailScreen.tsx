import type { JobDetail, WorkflowTemplateDetail } from '@comfyremote/shared';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, CardBody, CardHeader } from '../components/Card';
import { WorkflowForm } from '../components/WorkflowForm';
import { apiFetch } from '../lib/api-client';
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
            <View>
              <Text style={styles.title}>{tplQuery.data.name}</Text>
              {tplQuery.data.description ? (
                <Text style={styles.desc}>{tplQuery.data.description}</Text>
              ) : null}
              <Text style={styles.version}>版本 {tplQuery.data.version}</Text>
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
