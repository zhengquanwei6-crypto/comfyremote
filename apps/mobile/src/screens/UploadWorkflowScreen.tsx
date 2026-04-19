import type {
  AnalyzedParamCandidate,
  AnalyzeWorkflowResponse,
  CreateWorkflowTemplateDto,
  ParamBinding,
  ParamField,
  WorkflowGraph,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as React from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card, CardBody, CardHeader } from '../components/Card';
import { TextField } from '../components/TextField';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';
import type { StackScreenProps } from '../navigation';

type Phase = 'input' | 'review';

/**
 * One row in the "review" phase. Mirrors `AnalyzedParamCandidate` but
 * carries UI-only state: whether the user wants to include this param
 * in the final template, and any inline edits to label / key they made.
 */
interface ReviewItem {
  candidate: AnalyzedParamCandidate;
  include: boolean;
  label: string;
  key: string;
}

export function UploadWorkflowScreen({
  navigation,
}: StackScreenProps<'UploadWorkflow'>) {
  const queryClient = useQueryClient();

  const [phase, setPhase] = React.useState<Phase>('input');

  // Phase 1 state — template meta + raw graph JSON.
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [rawJson, setRawJson] = React.useState('');
  const [jsonError, setJsonError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);

  // Phase 2 state — analysis result + per-row user overrides.
  const [graph, setGraph] = React.useState<WorkflowGraph | null>(null);
  const [items, setItems] = React.useState<ReviewItem[]>([]);

  const analyzeMutation = useMutation({
    mutationFn: async (parsed: WorkflowGraph) =>
      apiFetch<AnalyzeWorkflowResponse>('/workflows/analyze', {
        method: 'POST',
        body: { graph: parsed },
      }),
    onSuccess: (res, parsedGraph) => {
      setGraph(parsedGraph);
      setItems(
        res.params.map((c) => ({
          candidate: c,
          include: c.recommended,
          label: c.suggested.label,
          key: c.suggested.key,
        })),
      );
      setPhase('review');
      haptics.success();
      toast.success('解析完成', `识别到 ${res.params.length} 个可编辑参数`);
    },
    onError: (err: unknown) => {
      haptics.error();
      toast.error(
        '解析失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: async (dto: CreateWorkflowTemplateDto) =>
      apiFetch<WorkflowTemplateDetail>('/workflows', {
        method: 'POST',
        body: dto,
      }),
    onSuccess: (wf) => {
      haptics.success();
      toast.success('工作流已保存', wf.name);
      // Invalidate the list so the new template shows up immediately
      // when the user pops back to WorkflowListScreen.
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      navigation.replace('WorkflowDetail', { workflowId: wf.id });
    },
    onError: (err: unknown) => {
      haptics.error();
      toast.error(
        '保存失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  /** Quick-paste the clipboard straight into the JSON text area. */
  async function onPasteFromClipboard() {
    try {
      const text = await Clipboard.getStringAsync();
      if (!text) {
        haptics.warning();
        toast.info('剪贴板为空', '复制 ComfyUI 导出的 JSON 后再试');
        return;
      }
      setRawJson(text);
      setJsonError(null);
      haptics.light();
    } catch {
      toast.error('无法读取剪贴板');
    }
  }

  /**
   * Pick a `.json` file via the system document picker and slurp it
   * into the text area. We still show the raw text so the user can
   * tweak / inspect before analysing.
   */
  async function onPickJsonFile() {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const content = await FileSystem.readAsStringAsync(asset.uri);
      setRawJson(content);
      setJsonError(null);
      haptics.light();
      toast.info('已载入文件', asset.name);
    } catch (err) {
      toast.error(
        '读取文件失败',
        err instanceof Error ? err.message : '未知错误',
      );
    }
  }

  function onAnalyze() {
    Keyboard.dismiss();
    setJsonError(null);
    setNameError(null);

    if (!name.trim()) {
      setNameError('名称必填');
      haptics.warning();
      return;
    }
    if (!rawJson.trim()) {
      setJsonError('请粘贴工作流 JSON');
      haptics.warning();
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch (e) {
      setJsonError(
        e instanceof Error ? `JSON 解析失败: ${e.message}` : 'JSON 解析失败',
      );
      haptics.error();
      return;
    }

    // ComfyUI "Save (API Format)" exports the node map directly. Some
    // users paste the full editor export which wraps it in a `prompt`
    // / `workflow` object — unwrap the common cases so they don't have
    // to edit the file by hand.
    const graphCandidate = extractGraph(parsed);
    if (!graphCandidate) {
      setJsonError(
        '找不到节点数据。请确认使用 ComfyUI 的 "Save (API Format)" 导出。',
      );
      haptics.error();
      return;
    }

    analyzeMutation.mutate(graphCandidate);
  }

  function onSave() {
    if (!graph) return;
    const included = items.filter((it) => it.include);
    if (included.length === 0) {
      haptics.warning();
      toast.error('请至少保留一个参数', '否则工作流无法被使用');
      return;
    }

    // Surface duplicate-key / invalid-key issues locally so the user
    // doesn't have to wait for the server round-trip to see them.
    const keys = new Set<string>();
    for (const it of included) {
      const k = it.key.trim();
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(k)) {
        haptics.warning();
        toast.error('参数 key 不合法', `"${k}" 需以字母开头且仅含字母数字_`);
        return;
      }
      if (keys.has(k)) {
        haptics.warning();
        toast.error('参数 key 重复', `"${k}" 出现了两次，请改名`);
        return;
      }
      keys.add(k);
    }

    const paramSchema: ParamField[] = included.map((it) => ({
      ...it.candidate.suggested,
      key: it.key.trim(),
      label: it.label.trim() || it.candidate.suggested.label,
    }));

    const paramBindings: ParamBinding[] = included.map((it, i) => ({
      paramKey: paramSchema[i].key,
      nodeId: it.candidate.nodeId,
      inputKey: it.candidate.inputKey,
    }));

    const dto: CreateWorkflowTemplateDto = {
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
      graph,
      paramSchema,
      paramBindings,
    };
    createMutation.mutate(dto);
  }

  function toggleItem(nodeId: string, inputKey: string, include: boolean) {
    setItems((prev) =>
      prev.map((it) =>
        it.candidate.nodeId === nodeId && it.candidate.inputKey === inputKey
          ? { ...it, include }
          : it,
      ),
    );
  }

  function updateField(
    nodeId: string,
    inputKey: string,
    patch: Partial<Pick<ReviewItem, 'label' | 'key'>>,
  ) {
    setItems((prev) =>
      prev.map((it) =>
        it.candidate.nodeId === nodeId && it.candidate.inputKey === inputKey
          ? { ...it, ...patch }
          : it,
      ),
    );
  }

  const includedCount = items.filter((it) => it.include).length;

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        {phase === 'input' ? (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(120)}
            style={styles.phase}
          >
            <Card>
              <CardHeader title="工作流信息" />
              <CardBody>
                <TextField
                  label="名称"
                  placeholder="例如: SDXL 人像"
                  value={name}
                  onChangeText={(t) => {
                    setName(t);
                    if (nameError) setNameError(null);
                  }}
                  error={nameError}
                  maxLength={120}
                />
                <TextField
                  label="描述（可选）"
                  placeholder="这个工作流是做什么的？"
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  maxLength={1000}
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="工作流 JSON"
                right={
                  <Text style={styles.hint}>
                    ComfyUI → Save (API Format)
                  </Text>
                }
              />
              <CardBody>
                <View style={styles.actionRow}>
                  <Button
                    title="粘贴"
                    variant="secondary"
                    size="sm"
                    leftIcon={
                      <Ionicons
                        name="clipboard-outline"
                        size={16}
                        color={colors.foreground}
                      />
                    }
                    onPress={onPasteFromClipboard}
                    style={styles.actionBtn}
                  />
                  <Button
                    title="选择文件"
                    variant="secondary"
                    size="sm"
                    leftIcon={
                      <Ionicons
                        name="document-attach-outline"
                        size={16}
                        color={colors.foreground}
                      />
                    }
                    onPress={onPickJsonFile}
                    style={styles.actionBtn}
                  />
                  {rawJson ? (
                    <Button
                      title="清空"
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        setRawJson('');
                        setJsonError(null);
                        haptics.selection();
                      }}
                      style={styles.actionBtn}
                    />
                  ) : null}
                </View>

                <View
                  style={[
                    styles.jsonBox,
                    jsonError ? styles.jsonBoxError : null,
                  ]}
                >
                  <TextInput
                    style={styles.jsonInput}
                    value={rawJson}
                    onChangeText={(t) => {
                      setRawJson(t);
                      if (jsonError) setJsonError(null);
                    }}
                    placeholder={
                      '{\n  "3": { "class_type": "KSampler", "inputs": { ... } },\n  "4": { "class_type": "CheckpointLoaderSimple", ... }\n}'
                    }
                    placeholderTextColor={colors.muted}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                  />
                </View>
                {jsonError ? (
                  <Text style={styles.errorText}>{jsonError}</Text>
                ) : (
                  <Text style={styles.hint}>
                    在 ComfyUI 侧栏勾选「Enable Dev mode」后会出现「Save (API
                    Format)」，导出的 JSON 粘贴到这里即可。
                  </Text>
                )}
              </CardBody>
            </Card>

            <Button
              title={analyzeMutation.isPending ? '解析中…' : '解析工作流'}
              onPress={onAnalyze}
              loading={analyzeMutation.isPending}
              disabled={!name.trim() || !rawJson.trim()}
              leftIcon={
                <Ionicons
                  name="flash-outline"
                  size={18}
                  color={colors.primaryForeground}
                />
              }
            />
          </Animated.View>
        ) : (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(120)}
            style={styles.phase}
          >
            <View style={styles.reviewHeader}>
              <Text style={styles.reviewTitle}>选择要暴露的参数</Text>
              <Text style={styles.reviewCount}>
                已选 {includedCount} / {items.length}
              </Text>
            </View>

            {items.map((it, idx) => (
              <ReviewRow
                key={`${it.candidate.nodeId}:${it.candidate.inputKey}`}
                item={it}
                index={idx}
                onToggle={(v) =>
                  toggleItem(it.candidate.nodeId, it.candidate.inputKey, v)
                }
                onLabelChange={(v) =>
                  updateField(it.candidate.nodeId, it.candidate.inputKey, {
                    label: v,
                  })
                }
                onKeyChange={(v) =>
                  updateField(it.candidate.nodeId, it.candidate.inputKey, {
                    key: v,
                  })
                }
              />
            ))}

            <View style={styles.footerRow}>
              <Button
                title="返回修改"
                variant="secondary"
                onPress={() => {
                  setPhase('input');
                  haptics.selection();
                }}
                style={{ flex: 1 }}
              />
              <Button
                title={createMutation.isPending ? '保存中…' : '保存工作流'}
                onPress={onSave}
                loading={createMutation.isPending}
                disabled={includedCount === 0}
                style={{ flex: 1 }}
                leftIcon={
                  <Ionicons
                    name="save-outline"
                    size={18}
                    color={colors.primaryForeground}
                  />
                }
              />
            </View>
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

interface ReviewRowProps {
  item: ReviewItem;
  index: number;
  onToggle: (v: boolean) => void;
  onLabelChange: (v: string) => void;
  onKeyChange: (v: string) => void;
}

function ReviewRow({
  item,
  index,
  onToggle,
  onLabelChange,
  onKeyChange,
}: ReviewRowProps) {
  const { candidate } = item;
  const typeLabel = formatFieldType(candidate.suggested);

  return (
    <Animated.View
      entering={FadeInDown.delay(index * 30).duration(260).springify().damping(18)}
      style={[styles.reviewCard, !item.include && styles.reviewCardDisabled]}
    >
      <View style={styles.reviewTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.nodeTitle} numberOfLines={1}>
            {candidate.nodeTitle ?? candidate.nodeType}
          </Text>
          <Text style={styles.nodeMeta} numberOfLines={1}>
            #{candidate.nodeId} · {candidate.nodeType} · {candidate.inputKey}
          </Text>
        </View>
        <Switch
          value={item.include}
          onValueChange={(v) => {
            haptics.selection();
            onToggle(v);
          }}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.primaryForeground}
        />
      </View>

      <View style={styles.metaRow}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{typeLabel}</Text>
        </View>
        {candidate.recommended ? (
          <View style={[styles.badge, styles.badgeRecommended]}>
            <Text style={[styles.badgeText, styles.badgeTextRecommended]}>
              推荐
            </Text>
          </View>
        ) : null}
        <Text style={styles.currentValue} numberOfLines={1}>
          当前: {formatCurrent(candidate.currentValue)}
        </Text>
      </View>

      <Text style={styles.reason} numberOfLines={2}>
        {candidate.reason}
      </Text>

      {item.include ? (
        <Animated.View
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(120)}
          style={styles.editGrid}
        >
          <View style={styles.editCell}>
            <Text style={styles.editLabel}>标签</Text>
            <TextInput
              style={styles.editInput}
              value={item.label}
              onChangeText={onLabelChange}
              maxLength={120}
              placeholder="显示名称"
              placeholderTextColor={colors.muted}
            />
          </View>
          <View style={styles.editCell}>
            <Text style={styles.editLabel}>字段标识</Text>
            <TextInput
              style={styles.editInput}
              value={item.key}
              onChangeText={onKeyChange}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={64}
              placeholder="字段 key"
              placeholderTextColor={colors.muted}
            />
          </View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

/**
 * Accept the raw ComfyUI API-format node map, or common wrappers we've
 * seen users paste ("prompt" / "workflow" / { prompt: … }).
 */
function extractGraph(parsed: unknown): WorkflowGraph | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;

  // Already a node map? (every value looks like { class_type, inputs }).
  if (looksLikeGraph(obj)) return obj as WorkflowGraph;

  // Web UI export shape: { prompt: { <nodeId>: { class_type, … } } }.
  if (obj.prompt && looksLikeGraph(obj.prompt as Record<string, unknown>)) {
    return obj.prompt as WorkflowGraph;
  }

  // Sometimes it's { workflow: { prompt: … } }.
  if (obj.workflow && typeof obj.workflow === 'object') {
    const wf = obj.workflow as Record<string, unknown>;
    if (wf.prompt && looksLikeGraph(wf.prompt as Record<string, unknown>)) {
      return wf.prompt as WorkflowGraph;
    }
    if (looksLikeGraph(wf)) return wf as WorkflowGraph;
  }

  return null;
}

function looksLikeGraph(o: Record<string, unknown>): boolean {
  const values = Object.values(o);
  if (values.length === 0) return false;
  // A real graph has MOST entries shaped like { class_type: string, inputs: object }.
  let hits = 0;
  for (const v of values.slice(0, 20)) {
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      typeof (v as { class_type?: unknown }).class_type === 'string'
    ) {
      hits++;
    }
  }
  return hits >= Math.min(2, values.length);
}

function formatFieldType(field: ParamField): string {
  switch (field.type) {
    case 'string':
      return field.multiline ? '多行文本' : '文本';
    case 'number':
      return '数值';
    case 'boolean':
      return '开关';
    case 'enum':
      return `枚举(${field.options?.length ?? 0})`;
    case 'asset':
      return field.assetKind === 'MASK' ? '蒙版' : '图片';
  }
}

function formatCurrent(v: string | number | boolean): string {
  if (typeof v === 'string') {
    return v.length > 40 ? `${v.slice(0, 40)}…` : v;
  }
  return String(v);
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  phase: {
    gap: spacing.lg,
  },
  hint: {
    ...typography.small,
    color: colors.muted,
  },
  errorText: {
    ...typography.small,
    color: colors.destructive,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexShrink: 0,
  },
  jsonBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    minHeight: 180,
    padding: spacing.sm,
  },
  jsonBoxError: {
    borderColor: colors.destructive,
  },
  jsonInput: {
    ...typography.mono,
    color: colors.foreground,
    minHeight: 160,
    textAlignVertical: 'top',
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reviewTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  reviewCount: {
    ...typography.small,
    color: colors.muted,
  },
  reviewCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  reviewCardDisabled: {
    opacity: 0.55,
  },
  reviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  nodeTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  nodeMeta: {
    ...typography.small,
    color: colors.muted,
    fontFamily: 'Courier',
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  badgeRecommended: {
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    borderColor: colors.primary,
  },
  badgeText: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  badgeTextRecommended: {
    color: colors.primary,
    fontWeight: '600',
  },
  currentValue: {
    ...typography.small,
    color: colors.muted,
    flexShrink: 1,
    marginLeft: spacing.xs,
  },
  reason: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  editGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  editCell: {
    flex: 1,
    gap: 4,
  },
  editLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '600',
  },
  editInput: {
    ...typography.body,
    color: colors.foreground,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    backgroundColor: colors.cardAlt,
    minHeight: 36,
  },
  footerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
