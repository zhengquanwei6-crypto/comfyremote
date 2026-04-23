import { BadRequestException, Injectable } from '@nestjs/common';

import {
  ERROR_CODES,
  type AnalysisConfidence,
  type AnalyzedParamCandidate,
  type AnalyzeWorkflowResponse,
  type DirectParamBinding,
  type LoraStackItem,
  type LoraStackSlotBinding,
  type ParamField,
  type ParamFieldIntent,
  type ParamFieldType,
  type ParamRiskLevel,
  type ParamUiControl,
  type WorkflowGraph,
  type WorkflowNodeAnalysis,
} from '@comfyremote/shared';

interface NodeRecipe {
  category: string;
  description: string;
  requiredForRun?: boolean;
  riskLevel?: ParamRiskLevel;
  inputs: Record<string, InputRecipe>;
}

interface InputRecipe {
  type: ParamFieldType;
  label: string;
  recommended?: boolean;
  min?: number;
  max?: number;
  step?: number;
  multiline?: boolean;
  enumOptions?: string[];
  assetKind?: 'INPUT' | 'MASK';
  reason?: string;
  uiControl?: ParamUiControl;
  group?: string;
  source?: string;
  adminOnly?: boolean;
  requiredForRun?: boolean;
  riskLevel?: ParamRiskLevel;
  fieldIntent?: ParamFieldIntent;
  analysisConfidence?: AnalysisConfidence;
}

interface ParsedObjectInfoInputSpec {
  type: ParamFieldType;
  multiline?: boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  uiControl?: ParamUiControl;
  assetKind?: 'INPUT' | 'MASK';
}

interface ReadNodeResult {
  nodeId: string;
  nodeType: string;
  title: string | null;
  inputs: Record<string, unknown>;
}

interface LoraSlotDetection {
  nodeId: string;
  defaultLoraName?: string;
  current: LoraStackItem | null;
}

const KSAMPLER_SAMPLERS = [
  'euler',
  'euler_ancestral',
  'heun',
  'dpm_2',
  'dpm_2_ancestral',
  'lms',
  'dpm_fast',
  'dpm_adaptive',
  'dpmpp_2s_ancestral',
  'dpmpp_sde',
  'dpmpp_sde_gpu',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_2m_sde_gpu',
  'dpmpp_3m_sde',
  'dpmpp_3m_sde_gpu',
  'ddpm',
  'lcm',
  'ddim',
  'uni_pc',
  'uni_pc_bh2',
] as const;

const KSAMPLER_SCHEDULERS = [
  'normal',
  'karras',
  'exponential',
  'sgm_uniform',
  'simple',
  'ddim_uniform',
  'beta',
] as const;

const REQUIRED_NODE_TYPES = new Set([
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'CLIPTextEncode',
  'KSampler',
  'KSamplerAdvanced',
  'VAEDecode',
  'LoadImage',
  'VAEEncode',
]);

const HIGH_RISK_NODE_TYPES = new Set([
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'LoraLoader',
  'ControlNetLoader',
]);

const NODE_RECIPES: Record<string, NodeRecipe> = {
  KSampler: {
    category: '采样',
    description: '控制采样步数、CFG、种子和采样策略，是生图主链路中的核心节点。',
    requiredForRun: true,
    inputs: {
      seed: {
        type: 'number',
        label: '随机种子',
        recommended: true,
        step: 1,
        fieldIntent: 'free_text',
      },
      steps: {
        type: 'number',
        label: '步数',
        recommended: true,
        min: 1,
        max: 150,
        step: 1,
      },
      cfg: {
        type: 'number',
        label: 'CFG',
        recommended: true,
        min: 0,
        max: 30,
        step: 0.5,
      },
      sampler_name: {
        type: 'enum',
        label: '采样器',
        recommended: true,
        enumOptions: [...KSAMPLER_SAMPLERS],
      },
      scheduler: {
        type: 'enum',
        label: '调度器',
        recommended: true,
        enumOptions: [...KSAMPLER_SCHEDULERS],
      },
      denoise: {
        type: 'number',
        label: '重绘强度',
        min: 0,
        max: 1,
        step: 0.05,
      },
    },
  },
  KSamplerAdvanced: {
    category: '采样',
    description: '高级采样节点，适合控制起止步数和更细的生成流程。',
    requiredForRun: true,
    riskLevel: 'medium',
    inputs: {
      noise_seed: {
        type: 'number',
        label: '噪声种子',
        recommended: true,
        step: 1,
      },
      steps: {
        type: 'number',
        label: '步数',
        recommended: true,
        min: 1,
        max: 150,
        step: 1,
      },
      cfg: {
        type: 'number',
        label: 'CFG',
        recommended: true,
        min: 0,
        max: 30,
        step: 0.5,
      },
      sampler_name: {
        type: 'enum',
        label: '采样器',
        recommended: true,
        enumOptions: [...KSAMPLER_SAMPLERS],
      },
      scheduler: {
        type: 'enum',
        label: '调度器',
        recommended: true,
        enumOptions: [...KSAMPLER_SCHEDULERS],
      },
      start_at_step: {
        type: 'number',
        label: '起始步',
        min: 0,
        step: 1,
      },
      end_at_step: {
        type: 'number',
        label: '结束步',
        min: 0,
        step: 1,
      },
    },
  },
  CLIPTextEncode: {
    category: '提示词',
    description: '将文本提示词编码成 CLIP 条件，是正向/负向提示的主要入口。',
    requiredForRun: true,
    inputs: {
      text: {
        type: 'string',
        label: '提示词',
        recommended: true,
        multiline: true,
        uiControl: 'textarea',
        fieldIntent: 'prompt_positive',
      },
    },
  },
  CheckpointLoaderSimple: {
    category: '模型',
    description: '加载主模型 Checkpoint，是绝大多数工作流必需节点。',
    requiredForRun: true,
    riskLevel: 'high',
    inputs: {
      ckpt_name: {
        type: 'string',
        label: '主模型',
        uiControl: 'searchable_select',
        source: 'checkpoint',
        group: 'model',
        adminOnly: true,
        requiredForRun: true,
        riskLevel: 'high',
        fieldIntent: 'model',
      },
    },
  },
  CheckpointLoader: {
    category: '模型',
    description: '加载主模型及配置文件，适合更细的模型切换场景。',
    requiredForRun: true,
    riskLevel: 'high',
    inputs: {
      ckpt_name: {
        type: 'string',
        label: '主模型',
        uiControl: 'searchable_select',
        source: 'checkpoint',
        group: 'model',
        adminOnly: true,
        requiredForRun: true,
        riskLevel: 'high',
        fieldIntent: 'model',
      },
      config_name: {
        type: 'string',
        label: '模型配置',
        uiControl: 'searchable_select',
        source: 'checkpoint_config',
        group: 'model',
        adminOnly: true,
        riskLevel: 'high',
      },
    },
  },
  VAELoader: {
    category: '模型',
    description: '加载 VAE，用于控制解码效果。',
    riskLevel: 'medium',
    inputs: {
      vae_name: {
        type: 'string',
        label: 'VAE',
        uiControl: 'searchable_select',
        source: 'vae',
        group: 'model',
        adminOnly: true,
        riskLevel: 'medium',
      },
    },
  },
  EmptyLatentImage: {
    category: '尺寸',
    description: '生成空 Latent 画布，通常用于文生图工作流。',
    requiredForRun: true,
    inputs: {
      width: {
        type: 'number',
        label: '宽度',
        recommended: true,
        min: 64,
        max: 4096,
        step: 8,
      },
      height: {
        type: 'number',
        label: '高度',
        recommended: true,
        min: 64,
        max: 4096,
        step: 8,
      },
      batch_size: {
        type: 'number',
        label: '节点批量数',
        min: 1,
        max: 16,
        step: 1,
        uiControl: 'stepper',
        group: 'size',
      },
    },
  },
  LoadImage: {
    category: '输入',
    description: '加载用户输入图片，常见于图生图、ControlNet、蒙版流程。',
    requiredForRun: true,
    inputs: {
      image: {
        type: 'asset',
        label: '输入图片',
        recommended: true,
        assetKind: 'INPUT',
        group: 'input',
      },
    },
  },
  LoadImageMask: {
    category: '输入',
    description: '加载用户输入遮罩。',
    inputs: {
      image: {
        type: 'asset',
        label: '遮罩图片',
        recommended: true,
        assetKind: 'MASK',
        group: 'input',
      },
    },
  },
  ControlNetLoader: {
    category: 'ControlNet',
    description: '加载 ControlNet 模型。',
    riskLevel: 'medium',
    inputs: {
      control_net_name: {
        type: 'string',
        label: 'ControlNet 模型',
        uiControl: 'searchable_select',
        source: 'controlnet',
        group: 'controlnet',
        adminOnly: true,
        riskLevel: 'medium',
      },
    },
  },
};

@Injectable()
export class WorkflowAnalyzerService {
  analyze(
    graph: WorkflowGraph,
    context: { objectInfo?: Record<string, unknown> | null } = {},
  ): AnalyzeWorkflowResponse {
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Workflow graph must be a node-id -> node object map.',
      });
    }

    const objectInfo = context.objectInfo ?? null;
    const entries = Object.entries(graph)
      .map(([nodeId, raw]) => this.readNode(nodeId, raw))
      .filter((node): node is ReadNodeResult => Boolean(node));

    if (entries.length === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Workflow graph is empty.',
      });
    }

    const loraSlots = this.detectLoraSlots(entries);
    const coveredLoraKeys = new Set(
      loraSlots.flatMap((slot) => [
        `${slot.nodeId}:lora_name`,
        `${slot.nodeId}:strength_model`,
        `${slot.nodeId}:strength_clip`,
      ]),
    );

    const nodes = entries.map((node) =>
      this.buildNodeAnalysis(node, objectInfo),
    );
    const params: AnalyzedParamCandidate[] = [];

    if (loraSlots.length > 0) {
      params.push(this.buildLoraStackCandidate(loraSlots));
    }

    for (const node of entries) {
      const recipe = NODE_RECIPES[node.nodeType];
      for (const [inputKey, rawValue] of Object.entries(node.inputs)) {
        if (coveredLoraKeys.has(`${node.nodeId}:${inputKey}`)) continue;
        if (!isPrimitive(rawValue)) continue;
        const candidate = this.buildCandidate({
          node,
          inputKey,
          rawValue,
          recipe,
          objectInfo,
        });
        if (candidate) params.push(candidate);
      }
    }

    return {
      analysisMode: 'BASIC',
      params,
      nodes,
      warnings: this.buildWarnings(nodes),
    };
  }

  private buildCandidate(params: {
    node: ReadNodeResult;
    inputKey: string;
    rawValue: string | number | boolean;
    recipe?: NodeRecipe;
    objectInfo: Record<string, unknown> | null;
  }): AnalyzedParamCandidate | null {
    const { node, inputKey, rawValue, recipe, objectInfo } = params;
    const inputRecipe = recipe?.inputs[inputKey];
    const objectInfoSpec = this.readObjectInfoSpec(
      objectInfo,
      node.nodeType,
      inputKey,
    );

    if (!inputRecipe && !objectInfoSpec && !shouldSurfaceUnknownPrimitive(inputKey, rawValue)) {
      return null;
    }

    const type =
      inputRecipe?.type ??
      objectInfoSpec?.type ??
      inferTypeFromRawValue(rawValue, inputKey);
    const key = sanitizeKey(buildFieldKey(node, inputKey));
    const label = inputRecipe?.label ?? buildLabel(node, inputKey);
    const suggested: ParamField = {
      key,
      label,
      type,
      required: Boolean(inputRecipe?.recommended),
      description: buildDescription(node, inputKey, type, inputRecipe?.reason),
      group: inputRecipe?.group ?? inferGroup(node.nodeType, inputKey, type),
      uiControl:
        inputRecipe?.uiControl ??
        objectInfoSpec?.uiControl ??
        inferUiControl({
          type,
          multiline: inputRecipe?.multiline ?? objectInfoSpec?.multiline,
          inputKey,
          options: inputRecipe?.enumOptions ?? objectInfoSpec?.options,
          source: inputRecipe?.source,
        }),
      source: inputRecipe?.source ?? inferSource(inputKey),
      adminOnly: inputRecipe?.adminOnly,
      requiredForRun:
        inputRecipe?.requiredForRun ??
        recipe?.requiredForRun ??
        REQUIRED_NODE_TYPES.has(node.nodeType),
      riskLevel:
        inputRecipe?.riskLevel ??
        recipe?.riskLevel ??
        (HIGH_RISK_NODE_TYPES.has(node.nodeType) ? 'high' : 'low'),
      fieldIntent:
        inputRecipe?.fieldIntent ??
        inferFieldIntent(node.nodeType, inputKey, label),
      analysisConfidence:
        inputRecipe?.analysisConfidence ??
        (inputRecipe ? 'high' : objectInfoSpec ? 'medium' : 'low'),
      sourceNodeId: node.nodeId,
      sourceNodeType: node.nodeType,
      sourceNodeTitle: node.title,
      sourceInputKey: inputKey,
    };

    if (inputRecipe?.multiline || objectInfoSpec?.multiline || isPromptField(node.nodeType, inputKey, label)) {
      suggested.multiline = true;
      suggested.uiControl = 'textarea';
    }

    if (typeof rawValue === 'string' && type !== 'asset') {
      suggested.default = rawValue;
    }
    if (typeof rawValue === 'number') {
      suggested.default = rawValue;
    }
    if (typeof rawValue === 'boolean') {
      suggested.default = rawValue;
    }

    if (type === 'number') {
      const min = inputRecipe?.min ?? objectInfoSpec?.min;
      const max = inputRecipe?.max ?? objectInfoSpec?.max;
      const step = inputRecipe?.step ?? objectInfoSpec?.step;
      if (min !== undefined) suggested.min = min;
      if (max !== undefined) suggested.max = max;
      if (step !== undefined) suggested.step = step;
    }

    if (type === 'enum') {
      suggested.options =
        inputRecipe?.enumOptions?.slice() ??
        objectInfoSpec?.options?.slice() ??
        [];
      if (typeof rawValue === 'string' && !suggested.options.includes(rawValue)) {
        suggested.options.unshift(rawValue);
      }
    }

    if (type === 'asset') {
      suggested.assetKind = inputRecipe?.assetKind ?? objectInfoSpec?.assetKind ?? 'INPUT';
      suggested.uiControl = 'image_picker';
      delete suggested.default;
    }

    if (suggested.source) {
      suggested.uiControl = 'searchable_select';
    }

    const runtimeOverrideControls = buildRuntimeOverrideControls(
      suggested,
      suggested.options,
    );
    if (runtimeOverrideControls.length > 1 && type !== 'asset' && type !== 'lora_stack') {
      suggested.allowRuntimeOverride = true;
      suggested.runtimeOverrideControls = runtimeOverrideControls;
    }

    if (type === 'boolean' && suggested.uiControl !== 'switch') {
      suggested.uiControl = 'switch';
    }
    if (type === 'string' && isPromptField(node.nodeType, inputKey, label)) {
      suggested.fieldIntent = inferPromptIntent(node.title, label, inputKey);
      suggested.uiControl = 'textarea';
      suggested.multiline = true;
      suggested.allowRuntimeOverride = true;
      suggested.runtimeOverrideControls = ['textarea', 'text'];
    }

    const binding: DirectParamBinding = {
      kind: 'DIRECT',
      paramKey: suggested.key,
      nodeId: node.nodeId,
      inputKey,
    };

    return {
      nodeId: node.nodeId,
      nodeType: node.nodeType,
      nodeTitle: node.title,
      inputKey,
      currentValue: rawValue,
      suggested,
      binding,
      recommended: Boolean(inputRecipe?.recommended ?? isRecommendedField(node.nodeType, inputKey)),
      reason:
        inputRecipe?.reason ??
        `${node.title ?? node.nodeType} · ${label}`,
      requiredForRun: suggested.requiredForRun,
      riskLevel: suggested.riskLevel,
      usesAiEnhancement: false,
    };
  }

  private detectLoraSlots(entries: ReadNodeResult[]): LoraSlotDetection[] {
    return entries
      .filter(
        (node) =>
          /lora/i.test(node.nodeType) &&
          typeof node.inputs.lora_name === 'string' &&
          typeof node.inputs.strength_model === 'number' &&
          typeof node.inputs.strength_clip === 'number',
      )
      .sort((a, b) => compareNodeIds(a.nodeId, b.nodeId))
      .map((node): LoraSlotDetection => {
        const loraName = String(node.inputs.lora_name ?? '').trim();
        const strengthModel = asNumber(node.inputs.strength_model, 1);
        const strengthClip = asNumber(node.inputs.strength_clip, strengthModel);
        const enabled =
          loraName.length > 0 &&
          (Math.abs(strengthModel) > 0.0001 || Math.abs(strengthClip) > 0.0001);

        return {
          nodeId: node.nodeId,
          defaultLoraName: loraName || undefined,
          current:
            loraName.length > 0
              ? {
                  enabled,
                  loraName,
                  strengthModel,
                  strengthClip,
                }
              : null,
        };
      });
  }

  private buildLoraStackCandidate(
    slots: LoraSlotDetection[],
  ): AnalyzedParamCandidate {
    const currentItems = slots
      .map((slot) => slot.current)
      .filter((slot): slot is LoraStackItem => Boolean(slot));
    const suggested: ParamField = {
      key: 'loraStack',
      label: 'LoRA 叠加',
      type: 'lora_stack',
      default: currentItems,
      description:
        '把多个 LoRA 放到同一个编辑器里管理，可启用、禁用、调整顺序和权重。',
      uiControl: 'lora_stack_editor',
      group: 'lora',
      source: 'lora',
      fieldIntent: 'lora_stack',
      analysisConfidence: 'high',
      maxItems: slots.length,
      sourceNodeId: slots[0]?.nodeId,
      sourceNodeType: 'LoraLoader',
      sourceNodeTitle: null,
      sourceInputKey: 'lora_stack',
    };
    const binding = {
      kind: 'ADAPTER' as const,
      adapterType: 'LORA_STACK' as const,
      paramKey: suggested.key,
      slots: slots.map(
        (slot): LoraStackSlotBinding => ({
          nodeId: slot.nodeId,
          nameInputKey: 'lora_name',
          strengthModelInputKey: 'strength_model',
          strengthClipInputKey: 'strength_clip',
          defaultLoraName: slot.defaultLoraName,
        }),
      ),
    };

    return {
      nodeId: slots[0]?.nodeId ?? 'lora_stack',
      nodeType: 'LoraLoader',
      nodeTitle: 'LoRA 叠加',
      inputKey: 'lora_stack',
      currentValue: currentItems,
      suggested,
      binding,
      recommended: true,
      reason: `检测到 ${slots.length} 个 LoRA 槽位，已合并为可管理的 LoRA 栈编辑器。`,
      requiredForRun: false,
      riskLevel: 'medium',
      usesAiEnhancement: false,
    };
  }

  private buildNodeAnalysis(
    node: ReadNodeResult,
    objectInfo: Record<string, unknown> | null,
  ): WorkflowNodeAnalysis {
    const recipe = NODE_RECIPES[node.nodeType];
    const requiredForRun = recipe?.requiredForRun ?? REQUIRED_NODE_TYPES.has(node.nodeType);
    const riskLevel =
      recipe?.riskLevel ??
      (HIGH_RISK_NODE_TYPES.has(node.nodeType) ? 'high' : 'low');
    const description =
      recipe?.description ??
      describeFromObjectInfo(objectInfo, node.nodeType) ??
      `节点 ${node.nodeType} 已保留在工作流中，可编辑输入项会按已知规则、object_info 和运行时兜底进行识别。`;
    return {
      nodeId: node.nodeId,
      nodeType: node.nodeType,
      title: node.title,
      category: recipe?.category ?? inferCategory(node.nodeType),
      description,
      requiredForRun,
      riskLevel,
      warnings: requiredForRun ? ['该节点通常是工作流运行必需节点。'] : [],
    };
  }

  private buildWarnings(nodes: WorkflowNodeAnalysis[]): string[] {
    const warnings: string[] = [];
    if (!nodes.some((node) => /KSampler/i.test(node.nodeType))) {
      warnings.push('未识别到采样节点，请确认工作流是否依赖第三方采样器。');
    }
    if (!nodes.some((node) => /Save|Preview/i.test(node.nodeType))) {
      warnings.push('未识别到输出节点，请确认工作流能正确产出图像。');
    }
    return warnings;
  }

  private readObjectInfoSpec(
    objectInfo: Record<string, unknown> | null,
    nodeType: string,
    inputKey: string,
  ): ParsedObjectInfoInputSpec | null {
    if (!objectInfo) return null;
    const node = objectInfo[nodeType];
    if (!node || typeof node !== 'object') return null;
    const input = (node as { input?: unknown }).input;
    if (!input || typeof input !== 'object') return null;
    const required = (input as { required?: unknown }).required;
    const optional = (input as { optional?: unknown }).optional;
    const spec = readInputSpec(required, inputKey) ?? readInputSpec(optional, inputKey);
    if (!spec) return null;

    const [typeSpec, metaSpec] = spec;
    const meta =
      metaSpec && typeof metaSpec === 'object' && !Array.isArray(metaSpec)
        ? (metaSpec as Record<string, unknown>)
        : {};

    if (Array.isArray(typeSpec)) {
      const options = typeSpec.filter((item): item is string => typeof item === 'string');
      return {
        type: 'enum',
        options,
        uiControl: options.length > 6 ? 'searchable_select' : 'segmented',
      };
    }

    const token = typeof typeSpec === 'string' ? typeSpec.toUpperCase() : '';
    if (token === 'BOOLEAN') {
      return {
        type: 'boolean',
        uiControl: 'switch',
      };
    }
    if (token === 'INT' || token === 'FLOAT' || token === 'NUMBER') {
      return {
        type: 'number',
        min: asOptionalNumber(meta.min),
        max: asOptionalNumber(meta.max),
        step: asOptionalNumber(meta.step) ?? (token === 'INT' ? 1 : undefined),
        uiControl:
          asOptionalNumber(meta.min) !== undefined && asOptionalNumber(meta.max) !== undefined
            ? 'slider'
            : 'number',
      };
    }
    if (token === 'IMAGE') {
      return {
        type: 'asset',
        assetKind: /mask/i.test(inputKey) ? 'MASK' : 'INPUT',
      };
    }
    return {
      type: 'string',
      multiline: meta.multiline === true,
      uiControl: meta.multiline === true ? 'textarea' : 'text',
      options: inferSelectOptionsFromMeta(meta),
    };
  }

  private readNode(nodeId: string, raw: unknown): ReadNodeResult | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const node = raw as Record<string, unknown>;
    const nodeType = node.class_type;
    if (typeof nodeType !== 'string' || !nodeType.trim()) return null;
    const inputs =
      node.inputs && typeof node.inputs === 'object' && !Array.isArray(node.inputs)
        ? (node.inputs as Record<string, unknown>)
        : {};
    const meta = (node._meta as { title?: unknown } | undefined) ?? undefined;
    const title =
      typeof meta?.title === 'string' && meta.title.trim() ? meta.title.trim() : null;
    return { nodeId, nodeType, title, inputs };
  }
}

function isPrimitive(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function inferTypeFromRawValue(
  rawValue: string | number | boolean,
  inputKey: string,
): ParamFieldType {
  if (typeof rawValue === 'boolean') return 'boolean';
  if (typeof rawValue === 'number') return 'number';
  if (/image|mask/i.test(inputKey)) return 'asset';
  return 'string';
}

function shouldSurfaceUnknownPrimitive(
  inputKey: string,
  rawValue: string | number | boolean,
): boolean {
  if (typeof rawValue === 'boolean') return true;
  if (typeof rawValue === 'number') return true;
  return inputKey.length > 0 && String(rawValue).length <= 4000;
}

function buildFieldKey(node: ReadNodeResult, inputKey: string): string {
  const title = node.title?.replace(/\s+/g, '_');
  return title ? `${title}_${inputKey}` : `${node.nodeType}_${inputKey}`;
}

function sanitizeKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `p_${cleaned}`;
}

function buildLabel(node: ReadNodeResult, inputKey: string): string {
  if (isPromptField(node.nodeType, inputKey, node.title ?? '')) {
    return inferPromptIntent(node.title, node.title ?? '', inputKey) === 'prompt_negative'
      ? '负向提示词'
      : '正向提示词';
  }
  if (node.title) {
    return node.title;
  }
  return inputKey
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function buildDescription(
  node: ReadNodeResult,
  inputKey: string,
  type: ParamFieldType,
  reason?: string,
): string {
  if (reason?.trim()) return reason.trim();
  if (type === 'asset') {
    return `运行时会把用户上传的文件写入 ${node.nodeType}.${inputKey}。`;
  }
  return `${node.title ?? node.nodeType} 的 ${inputKey} 输入。`;
}

function inferUiControl(params: {
  type: ParamFieldType;
  multiline?: boolean;
  inputKey: string;
  options?: string[];
  source?: string;
}): ParamUiControl {
  if (params.type === 'asset') return 'image_picker';
  if (params.type === 'lora_stack') return 'lora_stack_editor';
  if (params.type === 'boolean') return 'switch';
  if (params.source) return 'searchable_select';
  if (params.type === 'enum') {
    return (params.options?.length ?? 0) > 6 ? 'searchable_select' : 'segmented';
  }
  if (params.type === 'number') {
    if (/batch|count/i.test(params.inputKey)) return 'stepper';
    return 'number';
  }
  return params.multiline ? 'textarea' : 'text';
}

function inferGroup(
  nodeType: string,
  inputKey: string,
  type: ParamFieldType,
): string {
  const key = inputKey.toLowerCase();
  if (type === 'asset') return 'input';
  if (type === 'lora_stack' || /lora/i.test(nodeType)) return 'lora';
  if (/cliptextencode/i.test(nodeType) || /prompt|text/.test(key)) return 'prompt';
  if (/checkpoint|vae/i.test(nodeType)) return 'model';
  if (/controlnet/i.test(nodeType)) return 'controlnet';
  if (/width|height|batch/.test(key)) return 'size';
  if (/steps|cfg|sampler|scheduler|seed|denoise/.test(key)) return 'sampling';
  return 'advanced';
}

function inferSource(inputKey: string): string | undefined {
  const key = inputKey.toLowerCase();
  if (key === 'ckpt_name') return 'checkpoint';
  if (key === 'config_name') return 'checkpoint_config';
  if (key === 'lora_name') return 'lora';
  if (key === 'vae_name') return 'vae';
  if (key === 'control_net_name') return 'controlnet';
  return undefined;
}

function buildRuntimeOverrideControls(
  field: Pick<ParamField, 'type' | 'uiControl' | 'source' | 'multiline'>,
  options?: string[],
): ParamUiControl[] {
  if (field.type === 'asset' || field.type === 'lora_stack') return [];
  if (field.type === 'boolean') return ['switch', 'select'];
  if (field.type === 'number') return ['number', 'slider', 'stepper'];
  if (field.type === 'enum') return ['segmented', 'select', 'searchable_select', 'text'];

  const controls = new Set<ParamUiControl>();
  controls.add(field.multiline ? 'textarea' : 'text');
  controls.add('text');
  controls.add('textarea');
  if (field.source || (options?.length ?? 0) > 0) {
    controls.add('select');
    controls.add('searchable_select');
  }
  return Array.from(controls);
}

function inferFieldIntent(
  nodeType: string,
  inputKey: string,
  label: string,
): ParamFieldIntent {
  if (/lora/i.test(nodeType)) return 'lora_stack';
  if (/ckpt_name|config_name/i.test(inputKey) || /模型/.test(label)) return 'model';
  if (isPromptField(nodeType, inputKey, label)) {
    return inferPromptIntent(null, label, inputKey);
  }
  if (/enable|enabled|toggle|switch|disable/i.test(inputKey)) return 'toggle';
  if (/text|string|prompt/i.test(inputKey)) return 'free_text';
  return 'unknown';
}

function inferPromptIntent(
  title: string | null,
  label: string,
  inputKey: string,
): ParamFieldIntent {
  const text = `${title ?? ''} ${label} ${inputKey}`.toLowerCase();
  if (/negative|neg|负向|反向/.test(text)) return 'prompt_negative';
  return 'prompt_positive';
}

function isPromptField(nodeType: string, inputKey: string, label: string): boolean {
  const text = `${nodeType} ${inputKey} ${label}`.toLowerCase();
  return /cliptextencode|prompt|text|提示词|正向|负向|反向/.test(text);
}

function isRecommendedField(nodeType: string, inputKey: string): boolean {
  const key = inputKey.toLowerCase();
  if (/cliptextencode/i.test(nodeType) && key === 'text') return true;
  return ['seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'width', 'height', 'denoise'].includes(key);
}

function describeFromObjectInfo(
  objectInfo: Record<string, unknown> | null,
  nodeType: string,
): string | null {
  if (!objectInfo) return null;
  const node = objectInfo[nodeType];
  if (!node || typeof node !== 'object') return null;
  const outputNode = (node as { output_node?: unknown }).output_node;
  if (outputNode === true) {
    return `节点 ${nodeType} 负责产出最终结果或预览。`;
  }
  return null;
}

function inferCategory(nodeType: string): string {
  if (/cliptextencode/i.test(nodeType)) return '提示词';
  if (/sampler/i.test(nodeType)) return '采样';
  if (/checkpoint|vae/i.test(nodeType)) return '模型';
  if (/image|mask/i.test(nodeType)) return '输入';
  if (/save|preview/i.test(nodeType)) return '输出';
  if (/lora/i.test(nodeType)) return 'LoRA';
  return '自定义';
}

function readInputSpec(container: unknown, key: string): unknown[] | null {
  if (!container || typeof container !== 'object') return null;
  const spec = (container as Record<string, unknown>)[key];
  return Array.isArray(spec) ? spec : null;
}

function inferSelectOptionsFromMeta(meta: Record<string, unknown>): string[] | undefined {
  const values = meta.values;
  if (!Array.isArray(values)) return undefined;
  const options = values.filter((item): item is string => typeof item === 'string');
  return options.length > 0 ? options : undefined;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function compareNodeIds(a: string, b: string): number {
  const aNum = Number(a);
  const bNum = Number(b);
  if (Number.isFinite(aNum) && Number.isFinite(bNum)) return aNum - bNum;
  return a.localeCompare(b);
}
