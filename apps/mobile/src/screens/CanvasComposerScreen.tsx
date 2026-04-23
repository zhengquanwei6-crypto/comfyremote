import type {
  ComfyResourcesResponse,
  CreateWorkflowTemplateDto,
  ParamBinding,
  ParamField,
  WorkflowGraph,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import type { StackScreenProps } from '../navigation';
import { colors, radius, spacing, typography } from '../theme';

type ComposerMode = 'txt2img' | 'img2img';

const SAMPLERS = ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_sde', 'lcm'];
const SCHEDULERS = ['normal', 'karras', 'sgm_uniform', 'simple'];

export function CanvasComposerScreen({
  navigation,
}: StackScreenProps<'CanvasComposer'>) {
  const queryClient = useQueryClient();
  const [mode, setMode] = React.useState<ComposerMode>('txt2img');
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [enableLora, setEnableLora] = React.useState(false);
  const [loraSlots, setLoraSlots] = React.useState(2);

  const resourcesQuery = useQuery({
    queryKey: ['comfy-resources', 'canvas-composer'],
    queryFn: () => apiFetch<ComfyResourcesResponse>('/settings/comfy/resources'),
    staleTime: 60_000,
  });

  const createMutation = useMutation({
    mutationFn: async (dto: CreateWorkflowTemplateDto) =>
      apiFetch<WorkflowTemplateDetail>('/workflows', {
        method: 'POST',
        body: dto,
      }),
    onSuccess: (workflow) => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      haptics.success();
      toast.success('画布工作流已创建', workflow.name);
      navigation.replace('WorkflowDetail', { workflowId: workflow.id });
    },
    onError: (err: unknown) => {
      haptics.error();
      toast.error(
        '创建失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  function onCreate() {
    if (!name.trim()) {
      toast.error('请先填写工作流名称');
      haptics.warning();
      return;
    }
    const resources = resourcesQuery.data;
    const slotCount =
      enableLora && (resources?.loras?.length ?? 0) > 0
        ? Math.max(1, Math.min(4, loraSlots))
        : 0;
    const dto = buildComposerTemplate({
      mode,
      name: name.trim(),
      description: description.trim() || null,
      resources,
      loraSlots: slotCount,
    });
    createMutation.mutate(dto);
  }

  const steps = React.useMemo(
    () =>
      mode === 'txt2img'
        ? ['选择主模型', '输入正负提示词', '配置尺寸与采样', '保存输出']
        : ['选择主模型', '上传输入图', '输入正负提示词', '配置重绘强度与采样', '保存输出'],
    [mode],
  );

  const loraAvailable = (resourcesQuery.data?.loras.length ?? 0) > 0;

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <LinearGradient
          colors={['rgba(91, 124, 255, 0.24)', 'rgba(16, 28, 49, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.heroEyebrow}>步骤式画布创建器</Text>
          <Text style={styles.heroTitle}>从手机端直接生成可运行工作流</Text>
          <Text style={styles.heroDesc}>
            这一版优先保证文生图和图生图稳定出图。创建后会保存为真实的 ComfyUI 工作流模板，后续还能继续在表单里运行和调整。
          </Text>
        </LinearGradient>

        <View style={styles.modeRow}>
          {(['txt2img', 'img2img'] as ComposerMode[]).map((item) => {
            const active = item === mode;
            return (
              <Pressable
                key={item}
                onPress={() => setMode(item)}
                style={[styles.modeChip, active && styles.modeChipActive]}
              >
                <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                  {item === 'txt2img' ? '文生图' : '图生图'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.formCard}>
          <Field label="工作流名称">
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={mode === 'txt2img' ? '例如：移动端文生图模板' : '例如：移动端图生图模板'}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          </Field>
          <Field label="描述（可选）">
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="给这个模板补一句说明"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.multilineInput]}
              multiline
            />
          </Field>

          <View style={styles.optionRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>启用 LoRA 槽位</Text>
              <Text style={styles.fieldHint}>
                没有可用 LoRA 资源时会自动关闭。
              </Text>
            </View>
            <Switch
              value={enableLora && loraAvailable}
              onValueChange={(value) => setEnableLora(value)}
              trackColor={{ true: colors.primary, false: colors.borderStrong }}
              thumbColor={colors.foreground}
              disabled={!loraAvailable}
            />
          </View>

          {enableLora && loraAvailable ? (
            <View style={styles.optionRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>LoRA 插槽数</Text>
                <Text style={styles.fieldHint}>当前支持 1 到 4 个固定槽位。</Text>
              </View>
              <View style={styles.slotStepper}>
                <StepperButton
                  label="-"
                  onPress={() => setLoraSlots((prev) => Math.max(1, prev - 1))}
                />
                <Text style={styles.slotValue}>{loraSlots}</Text>
                <StepperButton
                  label="+"
                  onPress={() => setLoraSlots((prev) => Math.min(4, prev + 1))}
                />
              </View>
            </View>
          ) : (
            <Text style={styles.fieldHint}>
              {resourcesQuery.isPending
                ? '正在读取 ComfyUI 资源列表…'
                : loraAvailable
                  ? '你可以开启 LoRA 插槽，把 LoRA 编辑器一起带进模板。'
                  : '当前没有读取到 LoRA 资源，这个模板会先以主模型工作流创建。'}
            </Text>
          )}
        </View>

        <View style={styles.canvasPreview}>
          <Text style={styles.previewTitle}>工作流画布预览</Text>
          {steps.map((step, index) => (
            <View key={step} style={styles.previewNodeRow}>
              <View style={styles.previewNode}>
                <Text style={styles.previewNodeIndex}>{index + 1}</Text>
                <Text style={styles.previewNodeText}>{step}</Text>
              </View>
              {index < steps.length - 1 ? (
                <Ionicons name="arrow-down" size={16} color={colors.primary} />
              ) : null}
            </View>
          ))}
        </View>

        <Button
          title={createMutation.isPending ? '创建中…' : '保存为工作流模板'}
          loading={createMutation.isPending}
          onPress={onCreate}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function StepperButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.stepperBtn}>
      <Text style={styles.stepperBtnText}>{label}</Text>
    </Pressable>
  );
}

function buildComposerTemplate(params: {
  mode: ComposerMode;
  name: string;
  description: string | null;
  resources?: ComfyResourcesResponse;
  loraSlots: number;
}): CreateWorkflowTemplateDto {
  const checkpointDefault = params.resources?.checkpoints?.[0] ?? '';
  const defaultLoraName = params.resources?.loras?.[0] ?? '';
  const slots = Array.from({ length: params.loraSlots }, (_, index) => ({
    nodeId: String(10 + index),
    nameInputKey: 'lora_name',
    strengthModelInputKey: 'strength_model',
    strengthClipInputKey: 'strength_clip',
    defaultLoraName,
  }));

  const loraNodes: WorkflowGraph = {};
  let modelRef: [string, number] = ['1', 0];
  let clipRef: [string, number] = ['1', 1];

  slots.forEach((slot, index) => {
    const prevModel = modelRef;
    const prevClip = clipRef;
    loraNodes[slot.nodeId] = {
      class_type: 'LoraLoader',
      inputs: {
        model: prevModel,
        clip: prevClip,
        lora_name: defaultLoraName,
        strength_model: 0,
        strength_clip: 0,
      },
      _meta: { title: `LoRA ${index + 1}` },
    };
    modelRef = [slot.nodeId, 0];
    clipRef = [slot.nodeId, 1];
  });

  const baseGraph =
    params.mode === 'txt2img'
      ? buildTxt2ImgGraph(modelRef, clipRef, checkpointDefault)
      : buildImg2ImgGraph(modelRef, clipRef, checkpointDefault);
  const graph: WorkflowGraph = {
    ...baseGraph.prefix,
    ...loraNodes,
    ...baseGraph.suffix,
  };

  const paramSchema: ParamField[] = [
    {
      key: 'checkpoint',
      label: '主模型',
      type: 'string',
      required: true,
      default: checkpointDefault || undefined,
      description: '运行前请选择一个可用的 Checkpoint。',
      uiControl: 'searchable_select',
      group: 'model',
      source: 'checkpoint',
      requiredForRun: true,
      riskLevel: 'high',
      fieldIntent: 'model',
      analysisConfidence: 'high',
      sourceNodeId: '1',
      sourceNodeType: 'CheckpointLoaderSimple',
      sourceNodeTitle: '主模型',
      sourceInputKey: 'ckpt_name',
    },
    {
      key: 'positivePrompt',
      label: '正向提示词',
      type: 'string',
      required: true,
      default: '',
      description: '描述你想生成的主体、风格和细节。',
      uiControl: 'textarea',
      multiline: true,
      group: 'prompt',
      requiredForRun: true,
      fieldIntent: 'prompt_positive',
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['textarea', 'text'],
      sourceNodeId: params.mode === 'txt2img' ? '2' : '4',
      sourceNodeType: 'CLIPTextEncode',
      sourceNodeTitle: '正向提示词',
      sourceInputKey: 'text',
    },
    {
      key: 'negativePrompt',
      label: '负向提示词',
      type: 'string',
      required: false,
      default: '',
      description: '不希望出现在画面中的内容。',
      uiControl: 'textarea',
      multiline: true,
      group: 'prompt',
      fieldIntent: 'prompt_negative',
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['textarea', 'text'],
      sourceNodeId: params.mode === 'txt2img' ? '3' : '5',
      sourceNodeType: 'CLIPTextEncode',
      sourceNodeTitle: '负向提示词',
      sourceInputKey: 'text',
    },
    {
      key: 'steps',
      label: '步数',
      type: 'number',
      required: true,
      default: 28,
      min: 1,
      max: 80,
      step: 1,
      uiControl: 'slider',
      group: 'sampling',
      requiredForRun: true,
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['slider', 'stepper', 'number'],
      sourceNodeId: params.mode === 'txt2img' ? '5' : '6',
      sourceNodeType: 'KSampler',
      sourceNodeTitle: '采样参数',
      sourceInputKey: 'steps',
    },
    {
      key: 'cfg',
      label: 'CFG',
      type: 'number',
      required: true,
      default: 7,
      min: 0,
      max: 20,
      step: 0.5,
      uiControl: 'slider',
      group: 'sampling',
      requiredForRun: true,
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['slider', 'stepper', 'number'],
      sourceNodeId: params.mode === 'txt2img' ? '5' : '6',
      sourceNodeType: 'KSampler',
      sourceNodeTitle: '采样参数',
      sourceInputKey: 'cfg',
    },
    {
      key: 'sampler',
      label: '采样器',
      type: 'enum',
      required: true,
      default: SAMPLERS[0],
      options: [...SAMPLERS],
      uiControl: 'segmented',
      group: 'sampling',
      requiredForRun: true,
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['segmented', 'select', 'searchable_select', 'text'],
      sourceNodeId: params.mode === 'txt2img' ? '5' : '6',
      sourceNodeType: 'KSampler',
      sourceNodeTitle: '采样参数',
      sourceInputKey: 'sampler_name',
    },
    {
      key: 'scheduler',
      label: '调度器',
      type: 'enum',
      required: true,
      default: SCHEDULERS[0],
      options: [...SCHEDULERS],
      uiControl: 'segmented',
      group: 'sampling',
      requiredForRun: true,
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['segmented', 'select', 'searchable_select', 'text'],
      sourceNodeId: params.mode === 'txt2img' ? '5' : '6',
      sourceNodeType: 'KSampler',
      sourceNodeTitle: '采样参数',
      sourceInputKey: 'scheduler',
    },
    {
      key: 'seed',
      label: '随机种子',
      type: 'number',
      required: true,
      default: 0,
      step: 1,
      uiControl: 'number',
      group: 'sampling',
      requiredForRun: true,
      analysisConfidence: 'high',
      allowRuntimeOverride: true,
      runtimeOverrideControls: ['number', 'stepper', 'slider'],
      sourceNodeId: params.mode === 'txt2img' ? '5' : '6',
      sourceNodeType: 'KSampler',
      sourceNodeTitle: '采样参数',
      sourceInputKey: 'seed',
    },
  ];

  if (params.mode === 'txt2img') {
    paramSchema.splice(3, 0,
      {
        key: 'width',
        label: '宽度',
        type: 'number',
        required: true,
        default: 1024,
        min: 64,
        max: 2048,
        step: 8,
        uiControl: 'slider',
        group: 'size',
        requiredForRun: true,
        analysisConfidence: 'high',
        allowRuntimeOverride: true,
        runtimeOverrideControls: ['slider', 'stepper', 'number'],
        sourceNodeId: '4',
        sourceNodeType: 'EmptyLatentImage',
        sourceNodeTitle: '画布尺寸',
        sourceInputKey: 'width',
      },
      {
        key: 'height',
        label: '高度',
        type: 'number',
        required: true,
        default: 1024,
        min: 64,
        max: 2048,
        step: 8,
        uiControl: 'slider',
        group: 'size',
        requiredForRun: true,
        analysisConfidence: 'high',
        allowRuntimeOverride: true,
        runtimeOverrideControls: ['slider', 'stepper', 'number'],
        sourceNodeId: '4',
        sourceNodeType: 'EmptyLatentImage',
        sourceNodeTitle: '画布尺寸',
        sourceInputKey: 'height',
      },
    );
  }

  if (params.mode === 'img2img') {
    paramSchema.push(
      {
        key: 'inputImage',
        label: '输入图片',
        type: 'asset',
        required: true,
        description: '图生图必须上传一张输入图。',
        uiControl: 'image_picker',
        group: 'input',
        assetKind: 'INPUT',
        requiredForRun: true,
        analysisConfidence: 'high',
        sourceNodeId: '2',
        sourceNodeType: 'LoadImage',
        sourceNodeTitle: '输入图片',
        sourceInputKey: 'image',
      },
      {
        key: 'denoise',
        label: '重绘强度',
        type: 'number',
        required: true,
        default: 0.65,
        min: 0,
        max: 1,
        step: 0.05,
        uiControl: 'slider',
        group: 'sampling',
        requiredForRun: true,
        analysisConfidence: 'high',
        allowRuntimeOverride: true,
        runtimeOverrideControls: ['slider', 'stepper', 'number'],
        sourceNodeId: '6',
        sourceNodeType: 'KSampler',
        sourceNodeTitle: '采样参数',
        sourceInputKey: 'denoise',
      },
    );
  }

  if (slots.length > 0) {
    paramSchema.push({
      key: 'loraStack',
      label: 'LoRA 叠加',
      type: 'lora_stack',
      default: [],
      description: '在一个编辑器里统一管理多个 LoRA 及其权重。',
      uiControl: 'lora_stack_editor',
      group: 'lora',
      source: 'lora',
      fieldIntent: 'lora_stack',
      analysisConfidence: 'high',
      maxItems: slots.length,
      sourceNodeId: slots[0].nodeId,
      sourceNodeType: 'LoraLoader',
      sourceNodeTitle: 'LoRA 叠加',
      sourceInputKey: 'lora_stack',
    });
  }

  const paramBindings: ParamBinding[] = [
    { kind: 'DIRECT', paramKey: 'checkpoint', nodeId: '1', inputKey: 'ckpt_name' },
    {
      kind: 'DIRECT',
      paramKey: 'positivePrompt',
      nodeId: params.mode === 'txt2img' ? '2' : '4',
      inputKey: 'text',
    },
    {
      kind: 'DIRECT',
      paramKey: 'negativePrompt',
      nodeId: params.mode === 'txt2img' ? '3' : '5',
      inputKey: 'text',
    },
    ...(params.mode === 'txt2img'
      ? [
          { kind: 'DIRECT', paramKey: 'width', nodeId: '4', inputKey: 'width' } as const,
          { kind: 'DIRECT', paramKey: 'height', nodeId: '4', inputKey: 'height' } as const,
        ]
      : [
          { kind: 'DIRECT', paramKey: 'inputImage', nodeId: '2', inputKey: 'image' } as const,
          { kind: 'DIRECT', paramKey: 'denoise', nodeId: '6', inputKey: 'denoise' } as const,
        ]),
    {
      kind: 'DIRECT',
      paramKey: 'steps',
      nodeId: params.mode === 'txt2img' ? '5' : '6',
      inputKey: 'steps',
    },
    {
      kind: 'DIRECT',
      paramKey: 'cfg',
      nodeId: params.mode === 'txt2img' ? '5' : '6',
      inputKey: 'cfg',
    },
    {
      kind: 'DIRECT',
      paramKey: 'sampler',
      nodeId: params.mode === 'txt2img' ? '5' : '6',
      inputKey: 'sampler_name',
    },
    {
      kind: 'DIRECT',
      paramKey: 'scheduler',
      nodeId: params.mode === 'txt2img' ? '5' : '6',
      inputKey: 'scheduler',
    },
    {
      kind: 'DIRECT',
      paramKey: 'seed',
      nodeId: params.mode === 'txt2img' ? '5' : '6',
      inputKey: 'seed',
    },
    ...(slots.length > 0
      ? [
          {
            kind: 'ADAPTER',
            adapterType: 'LORA_STACK',
            paramKey: 'loraStack',
            slots,
          } as const,
        ]
      : []),
  ];

  return {
    name: params.name,
    description: params.description,
    graph,
    paramSchema,
    paramBindings,
  };
}

function buildTxt2ImgGraph(
  modelRef: [string, number],
  clipRef: [string, number],
  checkpointDefault: string,
) {
  return {
    prefix: {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: { ckpt_name: checkpointDefault },
        _meta: { title: '主模型' },
      },
    } satisfies WorkflowGraph,
    suffix: {
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: { text: '', clip: clipRef },
        _meta: { title: '正向提示词' },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: { text: '', clip: clipRef },
        _meta: { title: '负向提示词' },
      },
      '4': {
        class_type: 'EmptyLatentImage',
        inputs: { width: 1024, height: 1024, batch_size: 1 },
        _meta: { title: '画布尺寸' },
      },
      '5': {
        class_type: 'KSampler',
        inputs: {
          seed: 0,
          steps: 28,
          cfg: 7,
          sampler_name: SAMPLERS[0],
          scheduler: SCHEDULERS[0],
          denoise: 1,
          model: modelRef,
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['4', 0],
        },
        _meta: { title: '采样参数' },
      },
      '6': {
        class_type: 'VAEDecode',
        inputs: { samples: ['5', 0], vae: ['1', 2] },
        _meta: { title: 'VAE 解码' },
      },
      '7': {
        class_type: 'SaveImage',
        inputs: { filename_prefix: 'ComfyRemote', images: ['6', 0] },
        _meta: { title: '保存输出' },
      },
    } satisfies WorkflowGraph,
  };
}

function buildImg2ImgGraph(
  modelRef: [string, number],
  clipRef: [string, number],
  checkpointDefault: string,
) {
  return {
    prefix: {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: { ckpt_name: checkpointDefault },
        _meta: { title: '主模型' },
      },
      '2': {
        class_type: 'LoadImage',
        inputs: { image: '' },
        _meta: { title: '输入图片' },
      },
      '3': {
        class_type: 'VAEEncode',
        inputs: { pixels: ['2', 0], vae: ['1', 2] },
        _meta: { title: '图像编码' },
      },
    } satisfies WorkflowGraph,
    suffix: {
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: { text: '', clip: clipRef },
        _meta: { title: '正向提示词' },
      },
      '5': {
        class_type: 'CLIPTextEncode',
        inputs: { text: '', clip: clipRef },
        _meta: { title: '负向提示词' },
      },
      '6': {
        class_type: 'KSampler',
        inputs: {
          seed: 0,
          steps: 28,
          cfg: 7,
          sampler_name: SAMPLERS[0],
          scheduler: SCHEDULERS[0],
          denoise: 0.65,
          model: modelRef,
          positive: ['4', 0],
          negative: ['5', 0],
          latent_image: ['3', 0],
        },
        _meta: { title: '采样参数' },
      },
      '7': {
        class_type: 'VAEDecode',
        inputs: { samples: ['6', 0], vae: ['1', 2] },
        _meta: { title: 'VAE 解码' },
      },
      '8': {
        class_type: 'SaveImage',
        inputs: { filename_prefix: 'ComfyRemote', images: ['7', 0] },
        _meta: { title: '保存输出' },
      },
    } satisfies WorkflowGraph,
  };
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
  hero: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  heroEyebrow: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.h2,
    color: colors.foreground,
  },
  heroDesc: {
    ...typography.body,
    color: colors.mutedStrong,
    lineHeight: 21,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  modeChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeChipText: {
    ...typography.body,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  modeChipTextActive: {
    color: colors.primaryForeground,
  },
  formCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  fieldLabel: {
    ...typography.small,
    color: colors.mutedStrong,
    fontWeight: '700',
  },
  fieldHint: {
    ...typography.small,
    color: colors.muted,
    lineHeight: 18,
  },
  input: {
    ...typography.body,
    color: colors.foreground,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  multilineInput: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  slotStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepperBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnText: {
    ...typography.h3,
    color: colors.foreground,
  },
  slotValue: {
    ...typography.h3,
    color: colors.foreground,
    minWidth: 24,
    textAlign: 'center',
  },
  canvasPreview: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  previewTitle: {
    ...typography.h3,
    color: colors.foreground,
  },
  previewNodeRow: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  previewNode: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  previewNodeIndex: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '800',
    width: 18,
  },
  previewNodeText: {
    ...typography.body,
    color: colors.foreground,
    flex: 1,
  },
});
