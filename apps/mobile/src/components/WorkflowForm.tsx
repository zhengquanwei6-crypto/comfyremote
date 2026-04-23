import type {
  AssetUploadTicket,
  Asset,
  ComfyResourcesResponse,
  CreateJobDto,
  CreateWorkflowPresetDto,
  JobDetail,
  LoraStackItem,
  ListWorkflowPresetsResponse,
  ParamField,
  ParamUiControl,
  ParamValue,
  PromptAssistDto,
  PromptAssistResponse,
  UpdateWorkflowPresetDto,
  WorkflowPresetSummary,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
// Legacy FileSystem entrypoint — we need `uploadAsync` (binary PUT) +
// `getInfoAsync` (true size). The new File/Directory API in SDK 54 lacks
// a direct PUT-upload helper.
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  LayoutChangeEvent,
  Modal,
  Pressable,
  GestureResponderEvent,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, apiFetch } from '../lib/api-client';
import { buildAiFallbackCopy, formatAiReason } from '../lib/ai-utils';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';
import { Button } from './Button';
import { Progress } from './Progress';

type Scalar = ParamValue;

interface AssetSlot {
  status: 'idle' | 'uploading' | 'ready' | 'error';
  assetId: string | null;
  previewUri: string | null;
  filename: string | null;
  error: string | null;
  /** 0..1 — only meaningful while status === 'uploading'. */
  progress: number;
}

interface PromptAssistPreview {
  fieldKey: string;
  fieldLabel: string;
  mode: PromptAssistDto['mode'];
  sourceText: string;
  resultText: string;
}

export interface WorkflowFormProps {
  template: WorkflowTemplateDetail;
  initialValues?: Record<string, unknown>;
  /** Called with the created Job after a successful submit. */
  onSubmitted: (job: JobDetail) => void;
}

/**
 * Mobile parameter form. Mirrors the Web WorkflowForm: scalar fields
 * render as text/number/switch/enum, asset fields let the user pick an
 * image from the library which is uploaded through the API's two-phase
 * presigned flow. `initialValues` carries a previous job's params for
 * the Resubmit use case — asset fields are deliberately NOT prefilled.
 */
export function WorkflowForm({
  template,
  initialValues,
  onSubmitted,
}: WorkflowFormProps) {
  const schema = template.paramSchema;
  const queryClient = useQueryClient();

  const [values, setValues] = React.useState<Record<string, Scalar>>(() =>
    buildInitialValues(schema, initialValues),
  );
  const [controlOverrides, setControlOverrides] = React.useState<
    Record<string, ParamUiControl | null>
  >({});
  const [assets, setAssets] = React.useState<Record<string, AssetSlot>>(() => {
    const out: Record<string, AssetSlot> = {};
    for (const f of schema) {
      if (f.type === 'asset') {
        out[f.key] = {
          status: 'idle',
          assetId: null,
          previewUri: null,
          filename: null,
          error: null,
          progress: 0,
        };
      }
    }
    return out;
  });

  const [note, setNote] = React.useState('');
  const [batchCount, setBatchCount] = React.useState(1);
  const [editingPreset, setEditingPreset] =
    React.useState<WorkflowPresetSummary | null>(null);
  const [editingPresetName, setEditingPresetName] = React.useState('');
  const [promptAssistPreview, setPromptAssistPreview] =
    React.useState<PromptAssistPreview | null>(null);

  // Hidden/advanced fields support
  const visibleFields = React.useMemo(() => schema.filter((f) => !f.hidden), [schema]);
  const hiddenFields = React.useMemo(() => schema.filter((f) => f.hidden), [schema]);
  const assetFields = React.useMemo(
    () => visibleFields.filter((f) => f.type === 'asset'),
    [visibleFields],
  );
  const basicFields = React.useMemo(
    () => visibleFields.filter((f) => f.type !== 'asset'),
    [visibleFields],
  );
  const basicGroups = React.useMemo(
    () => groupFieldsForDisplay(basicFields),
    [basicFields],
  );
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [enabledHidden, setEnabledHidden] = React.useState<Record<string, boolean>>({});

  // Bottom-sheet state: which asset field (if any) is the user choosing
  // a source for (camera / library / cancel).
  const [pickerField, setPickerField] = React.useState<ParamField | null>(null);

  const hasAsset = React.useMemo(
    () => schema.some((f) => f.type === 'asset'),
    [schema],
  );
  const prefilled = Boolean(
    initialValues && Object.keys(initialValues).length > 0,
  );
  const hasSeedField = React.useMemo(
    () =>
      schema.some(
        (f) => f.type === 'number' && /(^|_)(seed|noise_seed)$/i.test(f.key),
      ),
    [schema],
  );
  const needsComfyResources = React.useMemo(
    () => schema.some((f) => f.uiControl === 'searchable_select' && f.source),
    [schema],
  );
  const resourcesQuery = useQuery({
    queryKey: ['comfy-resources'],
    queryFn: () =>
      apiFetch<ComfyResourcesResponse>('/settings/comfy/resources'),
    enabled: needsComfyResources,
    staleTime: 60_000,
  });
  const comfyResources = resourcesQuery.data;
  const presetsQuery = useQuery({
    queryKey: ['workflow-presets', template.id],
    queryFn: () =>
      apiFetch<ListWorkflowPresetsResponse>(`/workflows/${template.id}/presets`),
    staleTime: 30_000,
  });
  const savedPresets = presetsQuery.data?.items ?? [];
  const resourceNotice = React.useMemo(
    () => buildResourceNotice(schema, comfyResources),
    [schema, comfyResources],
  );

  const submitMutation = useMutation({
    mutationFn: async (dto: CreateJobDto) =>
      apiFetch<JobDetail>('/jobs', { method: 'POST', body: dto }),
    onSuccess: (job) => onSubmitted(job),
    onError: (err: unknown) => {
      const message =
        err instanceof ApiError ? err.message : (err as Error).message;
      toast.error('提交失败', message);
    },
  });
  const createPresetMutation = useMutation({
    mutationFn: async (dto: CreateWorkflowPresetDto) =>
      apiFetch<WorkflowPresetSummary>(`/workflows/${template.id}/presets`, {
        method: 'POST',
        body: dto,
      }),
    onSuccess: (preset) => {
      toast.success('预设已保存');
      setEditingPreset(preset);
      setEditingPresetName(preset.name);
      queryClient.invalidateQueries({ queryKey: ['workflow-presets', template.id] });
    },
    onError: (err: unknown) => {
      toast.error(
        '保存预设失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  const updatePresetMutation = useMutation({
    mutationFn: async ({
      presetId,
      dto,
    }: {
      presetId: string;
      dto: UpdateWorkflowPresetDto;
    }) =>
      apiFetch(`/workflows/presets/${presetId}`, {
        method: 'PATCH',
        body: dto,
      }),
    onSuccess: () => {
      toast.success('预设已更新');
      setEditingPreset(null);
      queryClient.invalidateQueries({ queryKey: ['workflow-presets', template.id] });
    },
    onError: (err: unknown) => {
      toast.error(
        '更新预设失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  const deletePresetMutation = useMutation({
    mutationFn: async (presetId: string) =>
      apiFetch(`/workflows/presets/${presetId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('预设已删除');
      setEditingPreset(null);
      queryClient.invalidateQueries({ queryKey: ['workflow-presets', template.id] });
    },
    onError: (err: unknown) => {
      toast.error(
        '删除预设失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  const promptAssistMutation = useMutation({
    mutationFn: async ({
      fieldKey,
      fieldLabel,
      sourceText,
      ...dto
    }: PromptAssistDto & {
      fieldKey: string;
      fieldLabel: string;
      sourceText: string;
    }) => {
      const response = await apiFetch<PromptAssistResponse>('/ai/prompt-assist', {
        method: 'POST',
        body: dto,
      });
      return { fieldKey, fieldLabel, sourceText, mode: dto.mode, response };
    },
    onSuccess: ({ fieldKey, fieldLabel, sourceText, mode, response }) => {
      const resultText = response.text.trim();
      if (response.available) {
        if (!resultText || resultText === sourceText.trim()) {
          toast.info('AI 已完成', '这次没有生成新的优化结果。');
          return;
        }
        setPromptAssistPreview({
          fieldKey,
          fieldLabel,
          mode,
          sourceText,
          resultText,
        });
        haptics.success();
        return;
      }
      if (response.reason === 'LLM_NO_MEANINGFUL_RESULT') {
        toast.info(
          '这次没生成新内容',
          '你可以稍微增加几个关键描述，或者直接重试一次。',
        );
        return;
      }
      toast.info('AI 暂不可用', buildAiFallbackCopy(response.reason));
    },
    onError: (err: unknown) => {
      const message = formatAiReason(
        err instanceof ApiError ? err.message : (err as Error).message,
      );
      toast.error('AI 辅助失败', message);
    },
  });
  async function onPickFromLibrary(field: ParamField) {
    setPickerField(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast.error('无法访问相册', '请在系统设置中授予权限');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      // SDK 54 / expo-image-picker@17 deprecated the `MediaTypeOptions`
      // enum in favour of a string-array form. The old value silently
      // resolves to `undefined`, which makes the picker throw on Android.
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    if (res.canceled || !res.assets?.[0]) return;
    await uploadPicked(field, res.assets[0]);
  }

  async function onPickFromCamera(field: ParamField) {
    setPickerField(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast.error('无法访问相机', '请在系统设置中授予权限');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    if (res.canceled || !res.assets?.[0]) return;
    await uploadPicked(field, res.assets[0]);
  }

  async function uploadPicked(
    field: ParamField,
    picked: ImagePicker.ImagePickerAsset,
  ) {
    const mimeType = picked.mimeType ?? 'image/jpeg';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
      toast.error('格式不支持', '仅支持 PNG / JPEG / WebP');
      haptics.warning();
      return;
    }
    const filename =
      picked.fileName ?? `upload-${Date.now()}.${mimeType.split('/')[1]}`;

    setAssets((prev) => ({
      ...prev,
      [field.key]: {
        status: 'uploading',
        assetId: null,
        previewUri: picked.uri,
        filename,
        error: null,
        progress: 0,
      },
    }));
    haptics.light();

    try {
      // Determine the true file size on disk. `picked.fileSize` is
      // frequently undefined on Android in SDK 54, and our presigned
      // URL signs Content-Length into the signature — a mismatch causes
      // MinIO to reject with `SignatureDoesNotMatch` (403).
      let sizeBytes = picked.fileSize ?? 0;
      if (!sizeBytes) {
        const info = await FileSystem.getInfoAsync(picked.uri);
        if (info.exists && 'size' in info && typeof info.size === 'number') {
          sizeBytes = info.size;
        }
      }
      if (!sizeBytes) throw new Error('Unable to determine file size');

      // Phase 1: obtain a presigned ticket from our API.
      const ticket = await apiFetch<AssetUploadTicket>('/assets', {
        method: 'POST',
        body: { type: 'INPUT', mimeType, sizeBytes, filename },
      });

      // Phase 2: Stream bytes to MinIO with a progress callback so the
      // user sees a live percentage fill the upload tile.
      const task = FileSystem.createUploadTask(
        ticket.uploadUrl,
        picked.uri,
        {
          httpMethod: 'PUT',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: ticket.headers,
        },
        (p) => {
          const pct = p.totalBytesExpectedToSend
            ? p.totalBytesSent / p.totalBytesExpectedToSend
            : 0;
          setAssets((prev) => {
            const slot = prev[field.key];
            if (!slot || slot.status !== 'uploading') return prev;
            return {
              ...prev,
              [field.key]: { ...slot, progress: Math.min(pct, 0.99) },
            };
          });
        },
      );
      const upload = await task.uploadAsync();
      if (!upload || upload.status < 200 || upload.status >= 300) {
        throw new Error(
          `PUT failed (${upload?.status ?? '??'}): ${
            upload?.body?.slice(0, 200) ?? ''
          }`,
        );
      }

      // Phase 3: tell our API the upload is done.
      await apiFetch<Asset>(`/assets/${ticket.assetId}/complete`, {
        method: 'POST',
        body: { width: picked.width, height: picked.height },
      });

      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'ready',
          assetId: ticket.assetId,
          previewUri: picked.uri,
          filename,
          error: null,
          progress: 1,
        },
      }));
      haptics.success();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : (err as Error).message;
      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'error',
          assetId: null,
          previewUri: picked.uri,
          filename,
          error: message,
          progress: 0,
        },
      }));
      toast.error('上传失败', message);
      haptics.error();
    }
  }

  function setValue(key: string, v: Scalar) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  function resetToDefaults() {
    setValues(buildInitialValues(schema));
    setControlOverrides({});
    setEnabledHidden({});
    haptics.selection();
    toast.info('已恢复默认参数');
  }

  function randomizeSeed() {
    const seed = Math.floor(Math.random() * 2_147_483_647);
    setValues((prev) => {
      const next = { ...prev };
      for (const f of schema) {
        if (f.type === 'number' && /(^|_)(seed|noise_seed)$/i.test(f.key)) {
          next[f.key] = seed;
        }
      }
      return next;
    });
    haptics.light();
    toast.success('已随机种子', String(seed));
  }

  function assistPrompt(field: ParamField, mode: PromptAssistDto['mode']) {
    const text = values[field.key];
    if (typeof text !== 'string' || !text.trim()) {
      toast.error('请先输入提示词');
      return;
    }
    promptAssistMutation.mutate({
      fieldKey: field.key,
      fieldLabel: field.label ?? field.key,
      sourceText: text,
      text,
      mode,
    });
  }

  function applyPromptAssistPreview() {
    if (!promptAssistPreview) return;
    setValue(promptAssistPreview.fieldKey, promptAssistPreview.resultText);
    setPromptAssistPreview(null);
    toast.success('AI 结果已写入', promptAssistPreview.fieldLabel);
  }
  async function copyPromptAssistPreview() {
    if (!promptAssistPreview) return;
    await Clipboard.setStringAsync(promptAssistPreview.resultText);
    haptics.selection();
    toast.success('AI 结果已复制');
  }
  function retryPromptAssistPreview() {
    if (!promptAssistPreview || promptAssistMutation.isPending) return;
    const preview = promptAssistPreview;
    setPromptAssistPreview(null);
    promptAssistMutation.mutate({
      fieldKey: preview.fieldKey,
      fieldLabel: preview.fieldLabel,
      sourceText: preview.sourceText,
      text: preview.sourceText,
      mode: preview.mode,
    });
  }
  function dismissPromptAssistPreview() {
    if (!promptAssistPreview) return;
    Alert.alert('关闭 AI 结果', '可以先复制结果，或稍后重新生成。', [
      { text: '继续查看', style: 'cancel' },
      {
        text: '关闭',
        style: 'destructive',
        onPress: () => setPromptAssistPreview(null),
      },
    ]);
  }
  function canSubmit(): boolean {
    for (const f of schema) {
      // Skip disabled hidden fields
      if (f.hidden && !enabledHidden[f.key]) continue;
      if (f.type === 'asset') {
        const slot = assets[f.key];
        if (!slot) return false;
        if (slot.status !== 'ready') return false;
      } else if (f.required) {
        const v = values[f.key];
        if (v === null || v === undefined || v === '') return false;
      }
    }
    return !submitMutation.isPending;
  }

  async function onSubmit() {
    const params: Record<string, Scalar> = {};
    for (const f of schema) {
      // Skip disabled hidden fields — use server defaults
      if (f.hidden && !enabledHidden[f.key]) continue;
      if (f.type === 'asset') {
        params[f.key] = assets[f.key]?.assetId ?? null;
      } else {
        params[f.key] = values[f.key];
      }
    }

    const baseDto: CreateJobDto = {
      workflowTemplateId: template.id,
      params: params as CreateJobDto['params'],
      batchCount,
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    submitMutation.mutate(baseDto);
  }

  function saveCurrentPreset() {
    const params = buildPresetParams(schema, values, enabledHidden);
    if (Object.keys(params).length === 0) {
      toast.error('没有可保存的参数');
      return;
    }
    createPresetMutation.mutate({
      name: `预设 ${savedPresets.length + 1}`,
      params: params as CreateWorkflowPresetDto['params'],
    });
  }

  function applyPreset(params: Record<string, unknown>) {
    setValues((prev) => mergePresetValues(schema, prev, params));
    setEnabledHidden((prev) => {
      const next = { ...prev };
      for (const field of schema) {
        if (field.hidden && Object.prototype.hasOwnProperty.call(params, field.key)) {
          next[field.key] = true;
        }
      }
      return next;
    });
    toast.success('已套用预设');
  }

  function openPresetEditor(preset: WorkflowPresetSummary) {
    setEditingPreset(preset);
    setEditingPresetName(preset.name);
    haptics.selection();
  }

  function savePresetName() {
    if (!editingPreset) return;
    const name = editingPresetName.trim();
    if (!name) {
      toast.error('请输入预设名称');
      return;
    }
    updatePresetMutation.mutate({
      presetId: editingPreset.id,
      dto: { name },
    });
  }

  const requiredCount = schema.filter(
    (field) => field.required || field.requiredForRun,
  ).length;
  const readyAssetCount = assetFields.filter(
    (field) => assets[field.key]?.status === 'ready',
  ).length;

  return (
    <View style={styles.form}>
      <View style={styles.formHero}>
        <Text style={styles.formHeroEyebrow}>运行面板</Text>
        <Text style={styles.formHeroTitle}>配置这次任务的输入与参数</Text>
        <Text style={styles.formHeroDesc}>
          系统会按节点自动生成控件。你可以直接提交，也可以先保存为预设，之后一键复用。
        </Text>
        <View style={styles.formHeroStats}>
          <FormHeroStat label="字段" value={`${visibleFields.length}`} />
          <FormHeroStat label="图片输入" value={`${assetFields.length}`} />
          <FormHeroStat label="必填项" value={`${requiredCount}`} />
        </View>
      </View>

      {prefilled && (
        <View style={styles.notice}>
          <Ionicons name="refresh-outline" size={16} color={colors.primary} />
          <Text style={styles.noticeText}>
            已根据先前任务预填参数。
            {hasAsset ? '输入图片需要重新上传。' : ''}
          </Text>
        </View>
      )}

      <View style={styles.presetRow}>
        <PresetButton icon="refresh-outline" label="默认值" onPress={resetToDefaults} />
        {hasSeedField ? (
          <PresetButton icon="dice-outline" label="随机种子" onPress={randomizeSeed} />
        ) : null}
        <PresetButton
          icon="bookmark-outline"
          label={createPresetMutation.isPending ? '保存中' : '保存预设'}
          onPress={saveCurrentPreset}
        />
      </View>

      {savedPresets.length > 0 ? (
        <View style={styles.savedPresetRow}>
          {savedPresets.slice(0, 8).map((preset) => (
            <Pressable
              key={preset.id}
              onPress={() => applyPreset(preset.params)}
              onLongPress={() => openPresetEditor(preset)}
              style={({ pressed }) => [
                styles.savedPresetChip,
                pressed && styles.savedPresetChipPressed,
              ]}
            >
              <Ionicons name="flash-outline" size={14} color={colors.foreground} />
              <Text style={styles.savedPresetText} numberOfLines={1}>
                {preset.name}
              </Text>
              <Pressable
                onPress={() => openPresetEditor(preset)}
                hitSlop={8}
                style={styles.savedPresetEdit}
              >
                <Ionicons name="ellipsis-horizontal" size={15} color={colors.mutedStrong} />
              </Pressable>
            </Pressable>
          ))}
        </View>
      ) : null}

      {resourceNotice ? (
        <View
          style={[
            styles.resourceNotice,
            resourceNotice.variant === 'warning'
              ? styles.resourceNoticeWarning
              : styles.resourceNoticeInfo,
          ]}
        >
          <Ionicons
            name={
              resourceNotice.variant === 'warning'
                ? 'alert-circle-outline'
                : 'server-outline'
            }
            size={16}
            color={
              resourceNotice.variant === 'warning'
                ? colors.warning
                : colors.primary
            }
          />
          <Text style={styles.resourceNoticeText}>{resourceNotice.message}</Text>
        </View>
      ) : null}

      {assetFields.length > 0 ? (
        <Section title="图片输入" subtitle="上传生成任务所需的输入图或蒙版">
          {assetFields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              value={values[field.key] ?? null}
              asset={assets[field.key]}
              resources={comfyResources}
              onChange={(v) => setValue(field.key, v)}
              controlOverride={controlOverrides[field.key] ?? null}
              onControlOverrideChange={(control) =>
                setControlOverrides((prev) => ({ ...prev, [field.key]: control }))
              }
              onPromptAssist={(mode) => assistPrompt(field, mode)}
              promptAssistPending={
                promptAssistMutation.isPending &&
                promptAssistMutation.variables?.fieldKey === field.key
              }
              onPickAsset={() => {
                haptics.selection();
                setPickerField(field);
              }}
            />
          ))}
        </Section>
      ) : null}

      {basicFields.length > 0 ? (
        <Section title="基础参数" subtitle="日常生成最常调整的参数">
          {basicGroups.map((group) => {
            const dimensionKeys = findDimensionFieldKeys(group.fields);
            return (
              <View key={group.key} style={styles.groupBlock}>
                <View style={styles.groupHeader}>
                  <Text style={styles.groupTitle}>{group.title}</Text>
                  {group.subtitle ? (
                    <Text style={styles.groupSubtitle}>{group.subtitle}</Text>
                  ) : null}
                </View>
                {dimensionKeys ? (
                  <SizePresetRow
                    onApply={(width, height) => {
                      setValue(dimensionKeys.widthKey, width);
                      setValue(dimensionKeys.heightKey, height);
                      haptics.selection();
                    }}
                  />
                ) : null}
                {group.fields.map((field) => (
                  <FieldRow
                    key={field.key}
                    field={field}
                    value={values[field.key] ?? null}
                    asset={assets[field.key]}
                    resources={comfyResources}
                    onChange={(v) => setValue(field.key, v)}
                    controlOverride={controlOverrides[field.key] ?? null}
                    onControlOverrideChange={(control) =>
                      setControlOverrides((prev) => ({ ...prev, [field.key]: control }))
                    }
                    onPromptAssist={(mode) => assistPrompt(field, mode)}
                    promptAssistPending={
                      promptAssistMutation.isPending &&
                      promptAssistMutation.variables?.fieldKey === field.key
                    }
                    onPickAsset={() => {
                      haptics.selection();
                      setPickerField(field);
                    }}
                  />
                ))}
              </View>
            );
          })}
        </Section>
      ) : null}

      {hiddenFields.length > 0 && (
        <Section title="高级参数" subtitle="默认使用工作流配置，需要时再开启覆盖">
          <Pressable
            onPress={() => {
              haptics.selection();
              setAdvancedOpen((v) => !v);
            }}
            style={styles.advancedHeader}
          >
            <Text style={styles.advancedTitle}>
              高级设置 ({hiddenFields.length})
            </Text>
            <Text style={styles.advancedChevron}>
              {advancedOpen ? '▲' : '▼'}
            </Text>
          </Pressable>
          {advancedOpen &&
            hiddenFields.map((field) => {
              const enabled = !!enabledHidden[field.key];
              return (
                <View key={field.key} style={styles.advancedRow}>
                  <View style={styles.advancedToggleRow}>
                    <Switch
                      value={enabled}
                      onValueChange={() =>
                        setEnabledHidden((prev) => ({
                          ...prev,
                          [field.key]: !prev[field.key],
                        }))
                      }
                      trackColor={{
                        true: colors.primary,
                        false: colors.borderStrong,
                      }}
                      thumbColor={colors.foreground}
                      style={styles.advancedSwitch}
                    />
                    <Text
                      style={[
                        styles.label,
                        !enabled && { color: colors.muted },
                      ]}
                    >
                      {field.label ?? field.key}
                    </Text>
                  </View>
                  {enabled && (
                    <View style={styles.advancedFieldBody}>
                      {field.allowRuntimeOverride ? (
                        <RuntimeControlSwitcher
                          field={applyRuntimeControlOverride(
                            field,
                            controlOverrides[field.key] ?? null,
                          )}
                          value={controlOverrides[field.key] ?? null}
                          onChange={(control) =>
                            setControlOverrides((prev) => ({
                              ...prev,
                              [field.key]: control,
                            }))
                          }
                        />
                      ) : null}
                      {renderInput(
                        applyRuntimeControlOverride(
                          field,
                          controlOverrides[field.key] ?? null,
                        ),
                        values[field.key] ?? null,
                        assets[field.key],
                        comfyResources,
                        (v) => setValue(field.key, v),
                        () => {
                          haptics.selection();
                          setPickerField(field);
                        },
                      )}
                      {field.description ? (
                        <Text style={styles.help}>{field.description}</Text>
                      ) : null}
                      {isPromptLikeField(field) ? (
                        <PromptAssistBar
                          negative={isNegativePromptField(field)}
                          pending={
                            promptAssistMutation.isPending &&
                            promptAssistMutation.variables?.fieldKey === field.key
                          }
                          onPrimary={() =>
                            assistPrompt(
                              field,
                              isNegativePromptField(field)
                                ? 'generate_negative'
                                : 'optimize_positive',
                            )
                          }
                          onStyle={() => assistPrompt(field, 'style_rewrite')}
                        />
                      ) : null}
                    </View>
                  )}
                </View>
              );
            })}
        </Section>
      )}

      <Section title="任务设置" subtitle="备注和批量提交只影响本次任务">
        <View style={styles.row}>
          <Text style={styles.label}>备注</Text>
          <TextInput
            style={[styles.input, styles.noteInput]}
            value={note}
            onChangeText={setNote}
            placeholder="给这次任务加个备注…（可选）"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={500}
          />
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>生成数量</Text>
          <View style={styles.batchRow}>
            <Pressable
              onPress={() => setBatchCount((c) => Math.max(1, c - 1))}
              style={[styles.batchBtn, batchCount <= 1 && styles.stepperDisabled]}
              disabled={batchCount <= 1}
            >
              <Text style={styles.batchBtnText}>−</Text>
            </Pressable>
            <Text style={styles.batchValue}>{batchCount}</Text>
              <Pressable
                onPress={() => setBatchCount((c) => Math.min(16, c + 1))}
                style={[styles.batchBtn, batchCount >= 16 && styles.stepperDisabled]}
                disabled={batchCount >= 16}
            >
              <Text style={styles.batchBtnText}>+</Text>
            </Pressable>
          </View>
          {batchCount > 1 && (
            <Text style={styles.help}>
              将创建 1 个任务，并在任务详情中按批次展示 {batchCount} 张结果图
            </Text>
          )}
        </View>
      </Section>

      <View style={styles.submitSummary}>
        <View style={styles.submitSummaryHeader}>
          <Text style={styles.submitSummaryTitle}>提交前摘要</Text>
          <Text style={styles.submitSummaryMeta}>
            {batchCount > 1 ? `将生成 ${batchCount} 张图` : '单次生成'}
          </Text>
        </View>
        <View style={styles.submitSummaryGrid}>
          <SubmitSummaryItem label="预设" value={`${savedPresets.length} 个`} />
          <SubmitSummaryItem
            label="图片就绪"
            value={`${readyAssetCount}/${assetFields.length || 0}`}
          />
          <SubmitSummaryItem
            label="高级参数"
            value={`${Object.values(enabledHidden).filter(Boolean).length} 项`}
          />
        </View>
      </View>

      <Button
        title={
          batchCount > 1
            ? `生成 ${batchCount} 张图`
            : '提交任务'
        }
        onPress={onSubmit}
        loading={submitMutation.isPending}
        disabled={!canSubmit()}
        haptic="medium"
      />

      <PickerSheet
        field={pickerField}
        onClose={() => setPickerField(null)}
        onLibrary={(f) => onPickFromLibrary(f)}
        onCamera={(f) => onPickFromCamera(f)}
      />

      <PresetEditorModal
        preset={editingPreset}
        name={editingPresetName}
        saving={updatePresetMutation.isPending}
        deleting={deletePresetMutation.isPending}
        onNameChange={setEditingPresetName}
        onClose={() => setEditingPreset(null)}
        onSave={savePresetName}
        onDelete={() => {
          if (editingPreset) deletePresetMutation.mutate(editingPreset.id);
        }}
      />

      <PromptAssistResultModal
        preview={promptAssistPreview}
        pending={promptAssistMutation.isPending}
        onApply={applyPromptAssistPreview}
        onCopy={copyPromptAssistPreview}
        onRetry={retryPromptAssistPreview}
        onClose={dismissPromptAssistPreview}
      />
    </View>
  );
}

function PresetEditorModal({
  preset,
  name,
  saving,
  deleting,
  onNameChange,
  onClose,
  onSave,
  onDelete,
}: {
  preset: WorkflowPresetSummary | null;
  name: string;
  saving: boolean;
  deleting: boolean;
  onNameChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={Boolean(preset)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {preset ? (
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <View style={[styles.presetModal, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
            <Text style={styles.sheetTitle}>管理预设</Text>
            <TextInput
              value={name}
              onChangeText={onNameChange}
              placeholder="预设名称"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            <View style={styles.presetModalActions}>
              <Button
                title={saving ? '保存中...' : '保存名称'}
                onPress={onSave}
                loading={saving}
                disabled={saving || deleting}
              />
              <Button
                title={deleting ? '删除中...' : '删除预设'}
                variant="secondary"
                onPress={onDelete}
                loading={deleting}
                disabled={saving || deleting}
              />
            </View>
            <Button title="取消" variant="ghost" onPress={onClose} />
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

function PromptAssistResultModal({
  preview,
  pending,
  onApply,
  onCopy,
  onRetry,
  onClose,
}: {
  preview: PromptAssistPreview | null;
  pending: boolean;
  onApply: () => void;
  onCopy: () => Promise<void>;
  onRetry: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={Boolean(preview)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {preview ? (
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <View
            style={[
              styles.presetModal,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            <View style={styles.aiModalHeader}>
              <Ionicons name="sparkles-outline" size={18} color={colors.primary} />
              <Text style={styles.sheetTitle}>AI 建议已生成</Text>
            </View>
            <Text style={styles.aiModalCaption}>字段：{preview.fieldLabel}</Text>
            <View style={styles.aiResultBox}>
              <Text style={styles.aiResultText}>{preview.resultText}</Text>
            </View>
            <Text style={styles.help}>
              可以直接替换到当前输入框，也可以先复制结果后再手动处理。
            </Text>
            <View style={styles.presetModalActions}>
              <Button title="替换内容" onPress={onApply} disabled={pending} />
              <Button
                title="复制结果"
                variant="secondary"
                onPress={() => {
                  void onCopy();
                }}
                disabled={pending}
              />
            </View>
            <View style={styles.presetModalActions}>
              <Button
                title={pending ? '重新生成中...' : '重新生成'}
                variant="ghost"
                onPress={onRetry}
                disabled={pending}
              />
              <Button title="暂不处理" variant="ghost" onPress={onClose} />
            </View>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

function FormHeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.formHeroStat}>
      <Text style={styles.formHeroStatValue}>{value}</Text>
      <Text style={styles.formHeroStatLabel}>{label}</Text>
    </View>
  );
}

function SubmitSummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.submitSummaryItem}>
      <Text style={styles.submitSummaryItemValue}>{value}</Text>
      <Text style={styles.submitSummaryItemLabel}>{label}</Text>
    </View>
  );
}
/* ---------------------- source picker bottom sheet ---------------------- */

function PickerSheet({
  field,
  onClose,
  onLibrary,
  onCamera,
}: {
  field: ParamField | null;
  onClose: () => void;
  onLibrary: (field: ParamField) => void;
  onCamera: (field: ParamField) => void;
}) {
  const insets = useSafeAreaInsets();
  const visible = field !== null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible && (
        <Animated.View
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(140)}
          style={styles.sheetBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <Animated.View
            entering={FadeIn.duration(220).delay(40)}
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>选择图片来源</Text>
            <View style={styles.sheetActions}>
              <SheetAction
                label="📷 拍照"
                onPress={() => field && onCamera(field)}
              />
              <SheetAction
                label="🖼️ 从相册选择"
                onPress={() => field && onLibrary(field)}
              />
            </View>
            <Button
              title="取消"
              variant="ghost"
              onPress={onClose}
              haptic="selection"
            />
          </Animated.View>
        </Animated.View>
      )}
    </Modal>
  );
}

function SheetAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      style={({ pressed }) => [
        styles.sheetAction,
        pressed && styles.sheetActionPressed,
      ]}
    >
      <Text style={styles.sheetActionText}>{label}</Text>
    </Pressable>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function PresetButton({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.presetButton,
        pressed && styles.presetButtonPressed,
      ]}
    >
      <Ionicons name={icon} size={15} color={colors.primary} />
      <Text style={styles.presetButtonText}>{label}</Text>
    </Pressable>
  );
}

function PromptAssistBar({
  negative,
  pending,
  onPrimary,
  onStyle,
}: {
  negative: boolean;
  pending: boolean;
  onPrimary: () => void;
  onStyle: () => void;
}) {
  return (
    <View style={styles.promptAssistRow}>
      <Pressable
        onPress={onPrimary}
        disabled={pending}
        style={({ pressed }) => [
          styles.promptAssistButton,
          pressed && styles.promptAssistButtonPressed,
          pending && styles.promptAssistButtonDisabled,
        ]}
      >
        <Ionicons
          name={negative ? 'sparkles-outline' : 'color-wand-outline'}
          size={14}
          color={colors.primary}
        />
        <Text style={styles.promptAssistText}>
          {pending ? '处理中' : negative ? '生成负向' : 'AI 优化'}
        </Text>
      </Pressable>
      {!negative ? (
        <Pressable
          onPress={onStyle}
          disabled={pending}
          style={({ pressed }) => [
            styles.promptAssistButton,
            pressed && styles.promptAssistButtonPressed,
            pending && styles.promptAssistButtonDisabled,
          ]}
        >
          <Ionicons name="brush-outline" size={14} color={colors.primary} />
          <Text style={styles.promptAssistText}>风格改写</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------------------------- helpers ---------------------------- */

interface ResourceNotice {
  variant: 'info' | 'warning';
  message: string;
}

interface FieldGroupDescriptor {
  key: string;
  title: string;
  subtitle?: string;
  fields: ParamField[];
}

const GROUP_ORDER = [
  'prompt',
  'model',
  'lora',
  'controlnet',
  'size',
  'sampling',
  'input',
  'output',
  'other',
] as const;

const GROUP_META: Record<string, { title: string; subtitle?: string }> = {
  prompt: { title: '提示词', subtitle: '正向、负向和文本描述相关字段' },
  model: { title: '模型与加载器', subtitle: '主模型、VAE 与其他模型资源' },
  lora: { title: 'LoRA', subtitle: '风格或角色增强相关参数' },
  controlnet: { title: 'ControlNet', subtitle: '结构、姿态和条件控制参数' },
  size: { title: '尺寸与批次', subtitle: '画布大小与输出数量' },
  sampling: { title: '采样', subtitle: '步数、CFG、采样器和调度策略' },
  input: { title: '输入', subtitle: '工作流所需的外部输入' },
  output: { title: '输出', subtitle: '与结果格式相关的字段' },
  other: { title: '其他参数', subtitle: '未归入主分组的字段' },
};

const SIZE_PRESETS = [
  { label: '方图 1024', width: 1024, height: 1024 },
  { label: '竖版 832×1216', width: 832, height: 1216 },
  { label: '竖版 768×1344', width: 768, height: 1344 },
  { label: '横版 1216×832', width: 1216, height: 832 },
  { label: '横版 1344×768', width: 1344, height: 768 },
] as const;

function buildInitialValues(
  schema: ParamField[],
  overrides?: Record<string, unknown>,
): Record<string, Scalar> {
  const init: Record<string, Scalar> = {};
  for (const f of schema) {
    init[f.key] = pickInitial(f, overrides?.[f.key]);
  }
  return init;
}

function pickInitial(field: ParamField, override: unknown): Scalar {
  // Mirror Web WorkflowForm: explicit override (e.g. from ?from=<jobId>)
  // wins for compatible scalar types. Asset fields are never prefilled.
  if (field.type !== 'asset' && override !== undefined) {
    if (override === null) return null;
    if (field.type === 'number' && typeof override === 'number')
      return override;
    if (field.type === 'boolean' && typeof override === 'boolean')
      return override;
    if (
      (field.type === 'string' || field.type === 'enum') &&
      typeof override === 'string'
    ) {
      return override;
    }
    if (field.type === 'lora_stack' && Array.isArray(override)) {
      return override.filter(isLoraStackItem);
    }
  }
  if (field.default !== undefined) return field.default as Scalar;
  if (field.type === 'boolean') return false;
  if (field.type === 'number') return field.min ?? 0;
  if (field.type === 'lora_stack') return [];
  return '';
}

function buildPresetParams(
  schema: ParamField[],
  values: Record<string, Scalar>,
  enabledHidden: Record<string, boolean>,
): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  for (const field of schema) {
    if (field.type === 'asset') continue;
    if (field.hidden && !enabledHidden[field.key]) continue;
    const value = values[field.key];
    if (isPresetValueCompatible(field, value)) out[field.key] = value;
  }
  return out;
}

function mergePresetValues(
  schema: ParamField[],
  current: Record<string, Scalar>,
  params: Record<string, unknown>,
): Record<string, Scalar> {
  const next = { ...current };
  for (const field of schema) {
    if (field.type === 'asset') continue;
    const value = params[field.key];
    if (isPresetValueCompatible(field, value)) next[field.key] = value;
  }
  return next;
}

function isPresetValueCompatible(
  field: ParamField,
  value: unknown,
): value is Scalar {
  if (value === null) return true;
  if (field.type === 'number') return typeof value === 'number';
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'string' || field.type === 'enum')
    return typeof value === 'string';
  if (field.type === 'lora_stack') {
    return Array.isArray(value) && value.every(isLoraStackItem);
  }
  return false;
}

function resolveFieldGroup(field: ParamField): string {
  if (field.group) return field.group;
  if (isPromptLikeField(field)) return 'prompt';
  if (field.type === 'asset') return 'input';
  if (/width|height|batch/i.test(field.key)) return 'size';
  if (/steps|cfg|sampler|scheduler|seed|denoise/i.test(field.key)) return 'sampling';
  return 'other';
}

function groupFieldsForDisplay(fields: ParamField[]): FieldGroupDescriptor[] {
  const buckets = new Map<string, ParamField[]>();
  for (const field of fields) {
    const groupKey = resolveFieldGroup(field);
    const list = buckets.get(groupKey) ?? [];
    list.push(field);
    buckets.set(groupKey, list);
  }

  const orderedKeys = [
    ...GROUP_ORDER.filter((key) => buckets.has(key)),
    ...Array.from(buckets.keys()).filter(
      (key) => !GROUP_ORDER.includes(key as (typeof GROUP_ORDER)[number]),
    ),
  ];

  return orderedKeys.map((key) => {
    const meta = GROUP_META[key] ?? {
      title: key,
      subtitle: '该分组的工作流参数',
    };
    return {
      key,
      title: meta.title,
      subtitle: meta.subtitle,
      fields: buckets.get(key) ?? [],
    };
  });
}

function findDimensionFieldKeys(fields: ParamField[]) {
  const widthField = fields.find((field) => /^width$/i.test(field.key));
  const heightField = fields.find((field) => /^height$/i.test(field.key));
  if (!widthField || !heightField) return null;
  return { widthKey: widthField.key, heightKey: heightField.key };
}

function buildResourceNotice(
  schema: ParamField[],
  resources: ComfyResourcesResponse | undefined,
): ResourceNotice | null {
  const needsResources = schema.some(
    (field) => field.uiControl === 'searchable_select' && field.source,
  );
  if (!needsResources) return null;
  if (!resources) {
    return {
      variant: 'info',
      message: '正在读取 ComfyUI 资源列表，加载器节点会在就绪后提供可选内容。',
    };
  }
  if (resources.source === 'unavailable') {
    return {
      variant: 'warning',
      message: resources.error
        ? `暂时无法读取 ComfyUI 资源列表：${resources.error}。当前会保留已有值，但暂时无法为模型类节点提供校验后的下拉选项。`
        : '暂时无法读取 ComfyUI 资源列表。当前会保留已有值，但模型类节点暂时无法提供校验后的下拉选项。',
    };
  }
  const total =
    resources.checkpoints.length +
    resources.checkpointConfigs.length +
    resources.loras.length +
    resources.vaes.length +
    resources.controlnets.length;
  return {
    variant: 'info',
    message: `已同步 ${total} 项 ComfyUI 资源：Checkpoint ${resources.checkpoints.length}、配置 ${resources.checkpointConfigs.length}、LoRA ${resources.loras.length}、VAE ${resources.vaes.length}、ControlNet ${resources.controlnets.length}。`,
  };
}

function isPromptLikeField(field: ParamField): boolean {
  if (field.type !== 'string') return false;
  const text = `${field.key} ${field.label ?? ''} ${field.description ?? ''}`;
  return /prompt|positive|negative|提示词|正向|负向|反向/i.test(text);
}

function isNegativePromptField(field: ParamField): boolean {
  const text = `${field.key} ${field.label ?? ''} ${field.description ?? ''}`;
  return /negative|负向|反向/i.test(text);
}

function isLoraStackItem(value: unknown): value is LoraStackItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.enabled === 'boolean' &&
    typeof item.loraName === 'string' &&
    typeof item.strengthModel === 'number' &&
    typeof item.strengthClip === 'number'
  );
}

interface FieldRowProps {
  field: ParamField;
  value: Scalar;
  asset?: AssetSlot;
  resources?: ComfyResourcesResponse;
  onChange: (v: Scalar) => void;
  onPickAsset: () => void;
  controlOverride?: ParamUiControl | null;
  onControlOverrideChange?: (control: ParamUiControl | null) => void;
  onPromptAssist?: (mode: PromptAssistDto['mode']) => void;
  promptAssistPending?: boolean;
}

function FieldRow({
  field,
  value,
  asset,
  resources,
  onChange,
  onPickAsset,
  controlOverride,
  onControlOverrideChange,
  onPromptAssist,
  promptAssistPending,
}: FieldRowProps) {
  const effectiveField = React.useMemo(
    () => applyRuntimeControlOverride(field, controlOverride),
    [field, controlOverride],
  );

  return (
    <View style={styles.row}>
      <Text style={styles.label}>
        {field.label ?? field.key}
        {field.required ? <Text style={styles.required}> *</Text> : null}
      </Text>
      {field.description ? (
        <Text style={styles.help}>{field.description}</Text>
      ) : null}
      <FieldMetaBadges field={effectiveField} />
      {effectiveField.aiDescription ? (
        <Text style={styles.aiFieldHint}>{effectiveField.aiDescription}</Text>
      ) : null}
      {effectiveField.analysisConfidence === 'low' ? (
        <Text style={styles.help}>
          智能识别置信度较低，必要时可以切换输入方式或直接按原字段填写。
          {effectiveField.sourceNodeType && effectiveField.sourceInputKey
            ? ` 原节点：${effectiveField.sourceNodeType}.${effectiveField.sourceInputKey}`
            : ''}
        </Text>
      ) : null}
      {onControlOverrideChange && effectiveField.allowRuntimeOverride ? (
        <RuntimeControlSwitcher
          field={effectiveField}
          value={controlOverride ?? null}
          onChange={onControlOverrideChange}
        />
      ) : null}
      {renderInput(
        effectiveField,
        value,
        asset,
        resources,
        onChange,
        onPickAsset,
      )}
      {onPromptAssist && isPromptLikeField(effectiveField) ? (
        <PromptAssistBar
          negative={isNegativePromptField(effectiveField)}
          pending={Boolean(promptAssistPending)}
          onPrimary={() =>
            onPromptAssist(
              isNegativePromptField(effectiveField)
                ? 'generate_negative'
                : 'optimize_positive',
            )
          }
          onStyle={() => onPromptAssist('style_rewrite')}
        />
      ) : null}
    </View>
  );
}

function FieldMetaBadges({ field }: { field: ParamField }) {
  const badges = [
    field.requiredForRun ? { key: 'required', label: '运行必需' } : null,
    field.adminOnly ? { key: 'admin', label: '管理员' } : null,
    field.riskLevel === 'high'
      ? { key: 'risk-high', label: '高风险' }
      : field.riskLevel === 'medium'
        ? { key: 'risk-medium', label: '需谨慎' }
        : null,
  ].filter(Boolean) as Array<{ key: string; label: string }>;

  if (badges.length === 0) return null;

  return (
    <View style={styles.metaBadgeRow}>
      {badges.map((badge) => (
        <View key={badge.key} style={styles.metaBadge}>
          <Text style={styles.metaBadgeText}>{badge.label}</Text>
        </View>
      ))}
    </View>
  );
}

function applyRuntimeControlOverride(
  field: ParamField,
  override: ParamUiControl | null | undefined,
): ParamField {
  if (!override || !field.runtimeOverrideControls?.includes(override)) {
    return field;
  }
  const next: ParamField = { ...field, uiControl: override };
  if (override === 'textarea') next.multiline = true;
  if (override === 'text') next.multiline = false;
  return next;
}

function RuntimeControlSwitcher({
  field,
  value,
  onChange,
}: {
  field: ParamField;
  value: ParamUiControl | null;
  onChange: (control: ParamUiControl | null) => void;
}) {
  const options = field.runtimeOverrideControls ?? [];
  if (options.length <= 1) return null;

  return (
    <View style={styles.runtimeOverrideWrap}>
      <Text style={styles.runtimeOverrideLabel}>输入方式</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.runtimeOverrideRow}>
          {options.map((control) => {
            const active = (value ?? field.uiControl) === control;
            return (
              <Pressable
                key={control}
                onPress={() => {
                  haptics.selection();
                  onChange(active ? null : control);
                }}
                style={[
                  styles.runtimeOverrideChip,
                  active && styles.runtimeOverrideChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.runtimeOverrideChipText,
                    active && styles.runtimeOverrideChipTextActive,
                  ]}
                >
                  {formatControlLabel(control)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function LoraStackEditor({
  field,
  value,
  resources,
  onChange,
}: {
  field: ParamField;
  value: LoraStackItem[];
  resources: ComfyResourcesResponse | undefined;
  onChange: (v: Scalar) => void;
}) {
  const rows = value ?? [];
  const maxItems = field.maxItems ?? 4;
  const canAdd = rows.length < maxItems;
  const loraOptions = getDynamicOptions(
    { ...field, type: 'string', source: 'lora' },
    resources,
  );

  function commit(next: LoraStackItem[]) {
    onChange(next);
  }

  function addRow() {
    const fallbackName = loraOptions[0] ?? '';
    if (!fallbackName) {
      toast.info('暂无可用 LoRA', '当前无法从 ComfyUI 读取 LoRA 列表。');
      return;
    }
    commit([
      ...rows,
      {
        enabled: true,
        loraName: fallbackName,
        strengthModel: 1,
        strengthClip: 1,
      },
    ]);
  }

  return (
    <View style={styles.loraStackWrap}>
      {rows.length === 0 ? (
        <Text style={styles.help}>
          当前没有启用的 LoRA。你可以按需添加，最多 {maxItems} 条。
        </Text>
      ) : null}
      {rows.map((item, index) => (
        <View key={`${field.key}-${index}`} style={styles.loraCard}>
          <View style={styles.loraHeaderRow}>
            <Text style={styles.loraTitle}>LoRA #{index + 1}</Text>
            <View style={styles.loraHeaderActions}>
              <Switch
                value={item.enabled}
                onValueChange={(enabled) =>
                  commit(
                    rows.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, enabled } : row,
                    ),
                  )
                }
                trackColor={{ true: colors.primary, false: colors.borderStrong }}
                thumbColor={colors.foreground}
              />
              <Pressable
                onPress={() => {
                  if (index === 0) return;
                  const next = [...rows];
                  const [current] = next.splice(index, 1);
                  next.splice(index - 1, 0, current);
                  commit(next);
                }}
                hitSlop={8}
                style={styles.iconBtn}
              >
                <Ionicons name="arrow-up" size={16} color={colors.mutedStrong} />
              </Pressable>
              <Pressable
                onPress={() => {
                  if (index === rows.length - 1) return;
                  const next = [...rows];
                  const [current] = next.splice(index, 1);
                  next.splice(index + 1, 0, current);
                  commit(next);
                }}
                hitSlop={8}
                style={styles.iconBtn}
              >
                <Ionicons name="arrow-down" size={16} color={colors.mutedStrong} />
              </Pressable>
              <Pressable
                onPress={() => commit(rows.filter((_, rowIndex) => rowIndex !== index))}
                hitSlop={8}
                style={styles.iconBtn}
              >
                <Ionicons name="trash-outline" size={16} color={colors.destructive} />
              </Pressable>
            </View>
          </View>

          <SearchSelectControl
            field={{
              ...field,
              type: 'string',
              label: 'LoRA 名称',
              source: 'lora',
              uiControl: 'searchable_select',
            }}
            options={loraOptions}
            value={item.loraName}
            onChange={(next) =>
              commit(
                rows.map((row, rowIndex) =>
                  rowIndex === index
                    ? { ...row, loraName: typeof next === 'string' ? next : row.loraName }
                    : row,
                ),
              )
            }
          />

          <View style={styles.loraStrengthGrid}>
            <View style={styles.loraStrengthCell}>
              <Text style={styles.help}>模型权重</Text>
              <NumberControl
                field={{
                  key: `${field.key}_${index}_model`,
                  label: '模型权重',
                  type: 'number',
                  min: -2,
                  max: 2,
                  step: 0.05,
                  uiControl: 'slider',
                }}
                value={item.strengthModel}
                onChange={(next) =>
                  commit(
                    rows.map((row, rowIndex) =>
                      rowIndex === index
                        ? {
                            ...row,
                            strengthModel:
                              typeof next === 'number' ? next : row.strengthModel,
                          }
                        : row,
                    ),
                  )
                }
              />
            </View>
            <View style={styles.loraStrengthCell}>
              <Text style={styles.help}>CLIP 权重</Text>
              <NumberControl
                field={{
                  key: `${field.key}_${index}_clip`,
                  label: 'CLIP 权重',
                  type: 'number',
                  min: -2,
                  max: 2,
                  step: 0.05,
                  uiControl: 'slider',
                }}
                value={item.strengthClip}
                onChange={(next) =>
                  commit(
                    rows.map((row, rowIndex) =>
                      rowIndex === index
                        ? {
                            ...row,
                            strengthClip:
                              typeof next === 'number' ? next : row.strengthClip,
                          }
                        : row,
                    ),
                  )
                }
              />
            </View>
          </View>
        </View>
      ))}

      <Button
        title={canAdd ? '添加 LoRA' : `已达上限 (${maxItems})`}
        variant="secondary"
        size="sm"
        onPress={addRow}
        disabled={!canAdd}
      />
    </View>
  );
}

function SizePresetRow({
  onApply,
}: {
  onApply: (width: number, height: number) => void;
}) {
  return (
    <View style={styles.sizePresetRow}>
      {SIZE_PRESETS.map((preset) => (
        <Pressable
          key={preset.label}
          onPress={() => onApply(preset.width, preset.height)}
          style={({ pressed }) => [
            styles.sizePresetChip,
            pressed && styles.sizePresetChipPressed,
          ]}
        >
          <Text style={styles.sizePresetChipText}>{preset.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function StringInputControl({
  field,
  value,
  onChange,
}: {
  field: ParamField;
  value: Scalar;
  onChange: (v: Scalar) => void;
}) {
  const normalizedValue = value == null ? '' : String(value);
  const [draft, setDraft] = React.useState(normalizedValue);
  const multiline =
    field.multiline ||
    isPromptLikeField(field) ||
    (typeof field.default === 'string' && field.default.length > 40) ||
    normalizedValue.length > 80;

  React.useEffect(() => {
    setDraft((current) => (current === normalizedValue ? current : normalizedValue));
  }, [normalizedValue]);

  return (
    <TextInput
      value={draft}
      onChangeText={(text) => {
        setDraft(text);
        onChange(text);
      }}
      keyboardType="default"
      placeholder={field.description ?? ''}
      placeholderTextColor={colors.muted}
      multiline={multiline}
      autoCorrect={false}
      autoCapitalize="none"
      style={[styles.input, multiline && styles.multilineInput]}
    />
  );
}

function renderInput(
  field: ParamField,
  value: Scalar,
  asset: AssetSlot | undefined,
  resources: ComfyResourcesResponse | undefined,
  onChange: (v: Scalar) => void,
  onPickAsset: () => void,
): React.ReactElement {
  if (field.type === 'lora_stack') {
    return (
      <LoraStackEditor
        field={field}
        value={Array.isArray(value) ? (value as LoraStackItem[]) : []}
        resources={resources}
        onChange={onChange}
      />
    );
  }

  const explicitTextMode =
    field.uiControl === 'text' || field.uiControl === 'textarea';
  const options = getSelectableOptions(field, resources, value);

  if (field.type === 'boolean' && field.uiControl === 'switch') {
    return (
      <Switch
        value={Boolean(value)}
        onValueChange={(v) => onChange(v)}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
        thumbColor={colors.foreground}
      />
    );
  }

  if (field.type === 'boolean' && field.uiControl !== 'switch') {
    return (
      <OptionChips
        options={['true', 'false']}
        value={typeof value === 'boolean' ? String(value) : 'false'}
        onChange={(next) => onChange(next === 'true')}
      />
    );
  }

  if (!explicitTextMode && options.length > 0) {
    if (shouldUseSearchSelect(field, options)) {
      return (
        <SearchSelectControl
          field={field}
          options={options}
          value={typeof value === 'string' ? value : ''}
          onChange={onChange}
        />
      );
    }
    return (
      <OptionChips
        options={options}
        value={typeof value === 'string' ? value : ''}
        onChange={onChange}
      />
    );
  }
  if (field.type === 'asset') {
    return (
      <Pressable onPress={onPickAsset} style={styles.assetPicker}>
        {asset?.previewUri ? (
          <Image
            source={{ uri: asset.previewUri }}
            style={styles.assetPreview}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.assetPlaceholder}>
            <Text style={styles.assetPlaceholderText}>点按选择图片</Text>
          </View>
        )}
        {asset?.status === 'uploading' && (
          <>
            <View style={styles.assetOverlay}>
              <ActivityIndicator color={colors.primaryForeground} />
              <Text style={styles.assetProgressText}>
                {Math.round(asset.progress * 100)}%
              </Text>
            </View>
            <Progress
              value={asset.progress}
              indeterminate={asset.progress < 0.02}
              style={styles.assetProgress}
            />
          </>
        )}
        {asset?.status === 'ready' && (
          <View style={[styles.assetBadge, { backgroundColor: colors.success }]}>
            <Text style={styles.assetBadgeText}>已上传</Text>
          </View>
        )}
        {asset?.status === 'error' && (
          <View
            style={[styles.assetBadge, { backgroundColor: colors.destructive }]}
          >
            <Text style={styles.assetBadgeText}>错误</Text>
          </View>
        )}
      </Pressable>
    );
  }

  if (field.type === 'number') {
    return (
      <NumberControl
        field={field}
        value={typeof value === 'number' ? value : null}
        onChange={onChange}
      />
    );
  }

  return (
    <StringInputControl
      field={field}
      value={value}
      onChange={onChange}
    />
  );
}

function SearchSelectControl({
  field,
  options,
  value,
  onChange,
}: {
  field: ParamField;
  options: string[];
  value: string;
  onChange: (v: Scalar) => void;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');

  const filteredOptions = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter((option) =>
      option.toLowerCase().includes(normalized),
    );
  }, [options, query]);

  React.useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const displayValue = value || field.placeholder || '点按选择';

  return (
    <>
      <Pressable
        onPress={() => {
          haptics.selection();
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.selectTrigger,
          pressed && styles.selectTriggerPressed,
        ]}
      >
        <Text
          style={[
            styles.selectTriggerText,
            !value && styles.selectTriggerPlaceholder,
          ]}
          numberOfLines={2}
        >
          {displayValue}
        </Text>
        <Ionicons name="chevron-down" size={16} color={colors.mutedStrong} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View
            style={[
              styles.presetModal,
              styles.selectModal,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            <View style={styles.aiModalHeader}>
              <Text style={styles.sheetTitle}>{field.label}</Text>
              <Text style={styles.aiModalCaption}>搜索后选择一个可用值</Text>
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="搜索资源或选项"
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              autoCapitalize="none"
              style={styles.input}
            />
            <ScrollView
              style={styles.selectList}
              contentContainerStyle={styles.selectListContent}
              keyboardShouldPersistTaps="handled"
            >
              {filteredOptions.length > 0 ? (
                filteredOptions.map((option) => {
                  const selected = option === value;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => {
                        onChange(option);
                        haptics.selection();
                        setOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.selectOption,
                        selected && styles.selectOptionSelected,
                        pressed && styles.selectOptionPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.selectOptionText,
                          selected && styles.selectOptionTextSelected,
                        ]}
                      >
                        {option}
                      </Text>
                    </Pressable>
                  );
                })
              ) : (
                <Text style={styles.help}>没有匹配项，请换个关键词试试。</Text>
              )}
            </ScrollView>
            <View style={styles.presetModalActions}>
              <Button
                title="关闭"
                variant="ghost"
                onPress={() => setOpen(false)}
                haptic="selection"
              />
              <Button
                title="清空"
                variant="secondary"
                onPress={() => {
                  onChange('');
                  haptics.selection();
                  setOpen(false);
                }}
                haptic="selection"
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function OptionChips({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (v: Scalar) => void;
}) {
  return (
    <View style={styles.enumRow}>
      {options.map((opt) => {
        const selected = value === opt;
        return (
          <Pressable
            key={opt}
            onPress={() => onChange(opt)}
            style={[
              styles.enumChip,
              selected && styles.enumChipSelected,
            ]}
          >
            <Text
              style={[
                styles.enumChipText,
                selected && styles.enumChipTextSelected,
              ]}
              numberOfLines={2}
            >
              {opt}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function getSelectableOptions(
  field: ParamField,
  resources: ComfyResourcesResponse | undefined,
  value: Scalar,
): string[] {
  const options = field.type === 'enum'
    ? field.options ?? []
    : getDynamicOptions(field, resources);

  const selected =
    typeof value === 'string' && value.trim() && !options.includes(value)
      ? [value]
      : [];
  const fallbackDefault =
    typeof field.default === 'string' &&
    field.default.trim() &&
    !options.includes(field.default) &&
    !selected.includes(field.default)
      ? [field.default]
      : [];

  return [...fallbackDefault, ...selected, ...options].slice(0, 120);
}

function shouldUseSearchSelect(field: ParamField, options: string[]) {
  return (
    field.uiControl === 'searchable_select' ||
    field.uiControl === 'select' ||
    options.length > 6 ||
    options.some((option) => option.length > 18)
  );
}

function getDynamicOptions(
  field: ParamField,
  resources: ComfyResourcesResponse | undefined,
): string[] {
  if (!resources || resources.source === 'unavailable') return [];
  const source = field.source;
  return (
    source === 'checkpoint'
      ? resources.checkpoints
      : source === 'checkpoint_config'
        ? resources.checkpointConfigs
        : source === 'lora'
          ? resources.loras
          : source === 'vae'
            ? resources.vaes
            : source === 'controlnet'
              ? resources.controlnets
              : []
  ).slice(0, 120);
}

function formatControlLabel(control: ParamUiControl): string {
  switch (control) {
    case 'text':
      return '单行输入';
    case 'textarea':
      return '多行输入';
    case 'number':
      return '数字输入';
    case 'slider':
      return '滑块';
    case 'stepper':
      return '步进器';
    case 'switch':
      return '开关';
    case 'segmented':
      return '分段选择';
    case 'select':
      return '下拉选择';
    case 'searchable_select':
      return '可搜索下拉';
    case 'image_picker':
      return '图片选择';
    case 'lora_stack_editor':
      return 'LoRA 栈';
  }
}

function NumberControl({
  field,
  value,
  onChange,
}: {
  field: ParamField;
  value: number | null;
  onChange: (v: Scalar) => void;
}) {
  const [trackWidth, setTrackWidth] = React.useState(0);
  const min = field.min;
  const max = field.max;
  const step = field.step ?? 1;
  const hasRange = typeof min === 'number' && typeof max === 'number' && max > min;
  const numericValue = value ?? min ?? 0;
  const ratio = hasRange ? (numericValue - min) / (max - min) : 0;
  const clampedRatio = Math.max(0, Math.min(1, ratio));

  function clamp(next: number) {
    let out = next;
    if (typeof min === 'number') out = Math.max(min, out);
    if (typeof max === 'number') out = Math.min(max, out);
    const precision = decimalPlaces(step);
    return Number(out.toFixed(precision));
  }

  function commit(next: number) {
    onChange(clamp(next));
    haptics.selection();
  }

  function onTrackPress(e: GestureResponderEvent) {
    if (!hasRange || trackWidth <= 0) return;
    const x = Math.max(0, Math.min(trackWidth, e.nativeEvent.locationX));
    const raw = min + (x / trackWidth) * (max - min);
    const stepped = Math.round(raw / step) * step;
    commit(stepped);
  }

  return (
    <View style={styles.numberControl}>
      <View style={styles.numberTopRow}>
        <Pressable
          onPress={() => commit(numericValue - step)}
          style={({ pressed }) => [
            styles.stepperBtn,
            pressed && styles.stepperPressed,
          ]}
        >
          <Text style={styles.stepperText}>−</Text>
        </Pressable>
        <TextInput
          value={value == null ? '' : String(value)}
          onChangeText={(t) => {
            if (t === '') {
              onChange(null);
              return;
            }
            const n = Number(t);
            if (!Number.isNaN(n)) onChange(clamp(n));
          }}
          keyboardType="numeric"
          placeholder={field.placeholder ?? field.description ?? ''}
          placeholderTextColor={colors.muted}
          style={[styles.input, styles.numberInput]}
        />
        <Pressable
          onPress={() => commit(numericValue + step)}
          style={({ pressed }) => [
            styles.stepperBtn,
            pressed && styles.stepperPressed,
          ]}
        >
          <Text style={styles.stepperText}>+</Text>
        </Pressable>
      </View>
      {hasRange ? (
        <Pressable
          onPress={onTrackPress}
          onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
          style={styles.sliderTrack}
        >
          <View style={[styles.sliderFill, { width: `${clampedRatio * 100}%` }]} />
          <View style={[styles.sliderThumb, { left: `${clampedRatio * 100}%` }]} />
        </Pressable>
      ) : null}
      {hasRange ? (
        <View style={styles.rangeRow}>
          <Text style={styles.rangeText}>{min}</Text>
          <Text style={styles.rangeText}>{max}</Text>
        </View>
      ) : null}
    </View>
  );
}

function decimalPlaces(n: number) {
  const [, decimals = ''] = String(n).split('.');
  return Math.min(decimals.length, 6);
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.md,
  },
  formHero: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  formHeroEyebrow: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '700',
  },
  formHeroTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  formHeroDesc: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  formHeroStats: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  formHeroStat: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  formHeroStatValue: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  formHeroStatLabel: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  savedPresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  resourceNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  resourceNoticeInfo: {
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    borderColor: 'rgba(99, 102, 241, 0.25)',
  },
  resourceNoticeWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  resourceNoticeText: {
    ...typography.small,
    color: colors.foreground,
    flex: 1,
    lineHeight: 18,
  },
  savedPresetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    maxWidth: 180,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
  },
  savedPresetChipPressed: {
    opacity: 0.75,
  },
  savedPresetText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '700',
  },
  savedPresetEdit: {
    marginLeft: spacing.xs,
  },
  presetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    borderColor: colors.primary,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetButtonPressed: {
    opacity: 0.75,
  },
  presetButtonText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  promptAssistRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  promptAssistButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  promptAssistButtonPressed: {
    opacity: 0.75,
  },
  promptAssistButtonDisabled: {
    opacity: 0.55,
  },
  promptAssistText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '700',
  },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  sectionHeader: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  sectionSubtitle: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  sectionBody: {
    padding: spacing.md,
    gap: spacing.md,
  },
  groupBlock: {
    gap: spacing.md,
    paddingTop: spacing.xs,
  },
  groupHeader: {
    gap: spacing.xs,
  },
  groupTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  groupSubtitle: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    borderColor: colors.primary,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: {
    ...typography.small,
    color: colors.mutedStrong,
    flex: 1,
  },
  submitSummary: {
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  submitSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  submitSummaryTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  submitSummaryMeta: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '700',
  },
  submitSummaryGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  submitSummaryItem: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
  },
  submitSummaryItemValue: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  submitSummaryItemLabel: {
    ...typography.small,
    color: colors.muted,
    marginTop: 2,
  },
  row: {
    gap: spacing.xs,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  metaBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  metaBadgeText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  label: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
  required: {
    color: colors.destructive,
  },
  help: {
    ...typography.small,
    color: colors.muted,
  },
  aiFieldHint: {
    ...typography.small,
    color: colors.mutedStrong,
    lineHeight: 18,
  },
  input: {
    ...typography.body,
    color: colors.foreground,
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 44,
  },
  multilineInput: {
    minHeight: 104,
    textAlignVertical: 'top',
  },
  selectTrigger: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  selectTriggerPressed: {
    opacity: 0.78,
  },
  selectTriggerText: {
    ...typography.small,
    color: colors.foreground,
    flex: 1,
  },
  selectTriggerPlaceholder: {
    color: colors.muted,
  },
  noteInput: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  numberControl: {
    gap: spacing.sm,
  },
  numberTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  numberInput: {
    flex: 1,
    textAlign: 'center',
    fontFamily: 'Courier',
  },
  stepperBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepperPressed: {
    opacity: 0.75,
  },
  stepperText: {
    ...typography.h3,
    color: colors.foreground,
  },
  sliderTrack: {
    height: 28,
    justifyContent: 'center',
  },
  sliderFill: {
    position: 'absolute',
    left: 0,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    marginLeft: -9,
    borderRadius: 9,
    backgroundColor: colors.primaryForeground,
    borderWidth: 3,
    borderColor: colors.primary,
  },
  rangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rangeText: {
    ...typography.small,
    color: colors.muted,
    fontFamily: 'Courier',
  },
  enumRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  sizePresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  sizePresetChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  sizePresetChipPressed: {
    opacity: 0.78,
  },
  sizePresetChipText: {
    ...typography.small,
    color: colors.foreground,
    fontWeight: '700',
  },
  enumChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  enumChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  enumChipText: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  enumChipTextSelected: {
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  assetPicker: {
    width: '100%',
    aspectRatio: 1,
    maxHeight: 220,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.card,
  },
  assetPreview: {
    width: '100%',
    height: '100%',
  },
  assetPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetPlaceholderText: {
    ...typography.body,
    color: colors.muted,
  },
  assetOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetBadge: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  assetBadgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  assetProgressText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
    marginTop: spacing.xs,
    letterSpacing: 0.5,
  },
  assetProgress: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  presetModal: {
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  selectModal: {
    maxHeight: '78%',
  },
  presetModalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  aiModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  aiModalCaption: {
    ...typography.small,
    color: colors.mutedStrong,
    textAlign: 'center',
  },
  aiResultBox: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: spacing.md,
    minHeight: 120,
  },
  aiResultText: {
    ...typography.body,
    color: colors.foreground,
    lineHeight: 22,
  },
  selectList: {
    maxHeight: 320,
  },
  selectListContent: {
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  selectOption: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.cardAlt,
  },
  selectOptionPressed: {
    opacity: 0.8,
  },
  selectOptionText: {
    ...typography.small,
    color: colors.foreground,
    lineHeight: 20,
  },
  selectOptionTextSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  runtimeOverrideWrap: {
    gap: spacing.xs,
  },
  runtimeOverrideLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  runtimeOverrideRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  runtimeOverrideChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  runtimeOverrideChipActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(91, 124, 255, 0.16)',
  },
  runtimeOverrideChipText: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  runtimeOverrideChipTextActive: {
    color: colors.primary,
  },
  loraStackWrap: {
    gap: spacing.sm,
  },
  loraCard: {
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  loraHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  loraHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  loraTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '700',
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  loraStrengthGrid: {
    gap: spacing.sm,
  },
  loraStrengthCell: {
    gap: spacing.xs,
  },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    ...typography.h3,
    color: colors.foreground,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  sheetActions: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  sheetAction: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
  },
  sheetActionPressed: {
    backgroundColor: colors.borderStrong,
    opacity: 0.9,
  },
  sheetActionText: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
  // Advanced / hidden fields
  advancedSection: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  advancedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.card,
  },
  advancedTitle: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
  advancedChevron: {
    ...typography.small,
    color: colors.muted,
  },
  advancedRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  advancedToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  advancedSwitch: {
    transform: [{ scale: 0.8 }],
  },
  advancedFieldBody: {
    paddingLeft: spacing.xl + spacing.sm,
    gap: spacing.xs,
  },
  // Batch count
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  batchBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperDisabled: {
    opacity: 0.4,
  },
  batchBtnText: {
    ...typography.h3,
    color: colors.foreground,
  },
  batchValue: {
    ...typography.h3,
    color: colors.foreground,
    minWidth: 32,
    textAlign: 'center',
  },
});
