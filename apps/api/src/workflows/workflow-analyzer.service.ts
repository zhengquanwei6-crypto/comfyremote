import { BadRequestException, Injectable } from '@nestjs/common';

import {
  ERROR_CODES,
  type AnalyzedParamCandidate,
  type AnalyzeWorkflowResponse,
  type ParamField,
  type ParamFieldType,
  type WorkflowGraph,
} from '@comfyremote/shared';

/**
 * Heuristic recipe for one `class_type` in a ComfyUI graph. The
 * analyzer walks every node, checks this table for the node's type,
 * and emits one `AnalyzedParamCandidate` per listed input that's
 * present in the graph.
 *
 * `recommended` controls whether the mobile UI starts the toggle on
 * for this input — we default to `true` for the knobs most users
 * will want to expose (prompts, sampler, dimensions …).
 */
interface NodeRecipe {
  /** Short, human-friendly noun used to build labels and rationales. */
  category: string;
  inputs: Record<string, InputRecipe>;
}

interface InputRecipe {
  /** Param type to suggest. */
  type: ParamFieldType;
  /** Default Chinese label; the user can override in the UI. */
  label: string;
  recommended?: boolean;
  min?: number;
  max?: number;
  step?: number;
  multiline?: boolean;
  /**
   * Optional curated option list — if present we emit `type: 'enum'`
   * regardless of the declared `type`, since the graph value is almost
   * always one of these strings (samplers, schedulers…).
   */
  enumOptions?: string[];
  /** Required only when `type === 'asset'`. */
  assetKind?: 'INPUT' | 'MASK';
  /** Explains the param in the candidate list; defaults to label. */
  reason?: string;
}

/**
 * Samplers / schedulers shipped by stock ComfyUI. We hard-code the
 * common set instead of pulling from the live /object_info because
 * that would require a round-trip to the ComfyUI host and custom-node
 * installs vary. Users can still free-type via the string fallback on
 * the client if their sampler isn't in this list.
 */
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
];

const KSAMPLER_SCHEDULERS = [
  'normal',
  'karras',
  'exponential',
  'sgm_uniform',
  'simple',
  'ddim_uniform',
  'beta',
];

const NODE_RECIPES: Record<string, NodeRecipe> = {
  KSampler: {
    category: '采样',
    inputs: {
      seed: {
        type: 'number',
        label: '随机种子',
        recommended: true,
        step: 1,
        reason: '控制生成的随机性；改变它就会得到不同结果。',
      },
      steps: {
        type: 'number',
        label: '步数',
        recommended: true,
        min: 1,
        max: 150,
        step: 1,
        reason: '采样步数。越多越细但越慢，常用 20~30。',
      },
      cfg: {
        type: 'number',
        label: 'CFG',
        recommended: true,
        min: 0,
        max: 30,
        step: 0.5,
        reason: '提示词遵循强度。SDXL 常用 5~8。',
      },
      sampler_name: {
        type: 'enum',
        label: '采样器',
        recommended: true,
        enumOptions: KSAMPLER_SAMPLERS,
        reason: '采样算法，不同算法影响画面风格。',
      },
      scheduler: {
        type: 'enum',
        label: '调度器',
        recommended: true,
        enumOptions: KSAMPLER_SCHEDULERS,
        reason: '噪声调度策略。',
      },
      denoise: {
        type: 'number',
        label: '去噪强度',
        min: 0,
        max: 1,
        step: 0.05,
        reason: '图生图常用；1 = 完全重画，0 = 完全保留原图。',
      },
    },
  },
  KSamplerAdvanced: {
    category: '采样(高级)',
    inputs: {
      noise_seed: {
        type: 'number',
        label: '噪声种子',
        recommended: true,
        step: 1,
      },
      steps: { type: 'number', label: '步数', recommended: true, min: 1, max: 150, step: 1 },
      cfg: { type: 'number', label: 'CFG', recommended: true, min: 0, max: 30, step: 0.5 },
      sampler_name: {
        type: 'enum',
        label: '采样器',
        recommended: true,
        enumOptions: KSAMPLER_SAMPLERS,
      },
      scheduler: {
        type: 'enum',
        label: '调度器',
        recommended: true,
        enumOptions: KSAMPLER_SCHEDULERS,
      },
      start_at_step: { type: 'number', label: '起始步', min: 0, step: 1 },
      end_at_step: { type: 'number', label: '结束步', min: 0, step: 1 },
    },
  },
  CLIPTextEncode: {
    category: '提示词',
    inputs: {
      text: {
        type: 'string',
        label: '提示词',
        recommended: true,
        multiline: true,
        reason: '文本提示词。正面 / 负面会分别出现两个节点。',
      },
    },
  },
  CheckpointLoaderSimple: {
    category: '模型',
    inputs: {
      ckpt_name: {
        type: 'string',
        label: '主模型',
        recommended: false,
        reason: '主模型文件名（相对 ComfyUI 的 checkpoints 目录）。',
      },
    },
  },
  CheckpointLoader: {
    category: '模型',
    inputs: {
      ckpt_name: { type: 'string', label: '主模型', recommended: false },
      config_name: { type: 'string', label: '模型配置', recommended: false },
    },
  },
  LoraLoader: {
    category: 'LoRA',
    inputs: {
      lora_name: {
        type: 'string',
        label: 'LoRA 名称',
        recommended: true,
        reason: 'LoRA 文件名。',
      },
      strength_model: {
        type: 'number',
        label: 'LoRA 模型强度',
        recommended: true,
        min: -2,
        max: 2,
        step: 0.05,
      },
      strength_clip: {
        type: 'number',
        label: 'LoRA CLIP 强度',
        recommended: true,
        min: -2,
        max: 2,
        step: 0.05,
      },
    },
  },
  VAELoader: {
    category: 'VAE',
    inputs: {
      vae_name: { type: 'string', label: 'VAE 名称', recommended: false },
    },
  },
  EmptyLatentImage: {
    category: '画布',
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
        label: '批次数量',
        min: 1,
        max: 16,
        step: 1,
      },
    },
  },
  EmptySD3LatentImage: {
    category: '画布',
    inputs: {
      width: { type: 'number', label: '宽度', recommended: true, min: 64, max: 4096, step: 8 },
      height: { type: 'number', label: '高度', recommended: true, min: 64, max: 4096, step: 8 },
      batch_size: { type: 'number', label: '批次数量', min: 1, max: 16, step: 1 },
    },
  },
  LoadImage: {
    category: '输入图',
    inputs: {
      image: {
        type: 'asset',
        label: '输入图片',
        recommended: true,
        assetKind: 'INPUT',
        reason: '用户上传的输入图，替换节点里的硬编码文件名。',
      },
    },
  },
  CLIPSetLastLayer: {
    category: 'CLIP',
    inputs: {
      stop_at_clip_layer: {
        type: 'number',
        label: 'CLIP Skip',
        min: -12,
        max: -1,
        step: 1,
        reason: '常见取值 -1 或 -2。',
      },
    },
  },
  ControlNetLoader: {
    category: 'ControlNet',
    inputs: {
      control_net_name: { type: 'string', label: 'ControlNet 模型', recommended: false },
    },
  },
  ControlNetApplyAdvanced: {
    category: 'ControlNet',
    inputs: {
      strength: {
        type: 'number',
        label: 'ControlNet 强度',
        recommended: true,
        min: 0,
        max: 2,
        step: 0.05,
      },
      start_percent: { type: 'number', label: '起始比例', min: 0, max: 1, step: 0.05 },
      end_percent: { type: 'number', label: '结束比例', min: 0, max: 1, step: 0.05 },
    },
  },
};

/**
 * Node types that are outputs/sinks; nothing on them is interesting
 * to expose as a user param (they usually just save or preview).
 */
const IGNORED_NODE_TYPES = new Set([
  'SaveImage',
  'PreviewImage',
  'SaveAnimatedPNG',
  'SaveAnimatedWEBP',
  'PreviewAudio',
  'SaveAudio',
]);

@Injectable()
export class WorkflowAnalyzerService {
  /**
   * Walk the graph and return a list of param candidates, recommended
   * ones first, then the rest. The order matches what the mobile UI
   * shows so users see the common knobs at the top.
   */
  analyze(graph: WorkflowGraph): AnalyzeWorkflowResponse {
    if (!graph || typeof graph !== 'object') {
      throw new BadRequestException({
        code: ERROR_CODES.WORKFLOW_INVALID_GRAPH,
        message: 'Graph must be an object keyed by node id.',
      });
    }

    const raw: AnalyzedParamCandidate[] = [];
    const keyUsage = new Map<string, number>();

    for (const [nodeId, rawNode] of Object.entries(graph)) {
      const node = this.readNode(rawNode);
      if (!node) continue;
      if (IGNORED_NODE_TYPES.has(node.classType)) continue;

      const recipe = NODE_RECIPES[node.classType];
      for (const [inputKey, value] of Object.entries(node.inputs)) {
        if (!isPrimitive(value)) continue; // skip node-to-node connections

        const inputRecipe = recipe?.inputs[inputKey];
        const candidate = this.buildCandidate(
          nodeId,
          node.classType,
          node.title,
          inputKey,
          value,
          recipe,
          inputRecipe,
        );
        if (!candidate) continue;
        raw.push(candidate);

        // Count usage so the key-uniqueness pass below knows whether
        // to suffix with the node id.
        const base = candidate.suggested.key;
        keyUsage.set(base, (keyUsage.get(base) ?? 0) + 1);
      }
    }

    // Disambiguate keys: if the same `suggested.key` appears on more
    // than one node, suffix every occurrence with `_<nodeId>` so the
    // final paramSchema is valid (no duplicate keys).
    const disambiguated = raw.map((c) => {
      const base = c.suggested.key;
      if ((keyUsage.get(base) ?? 0) <= 1) return c;
      return {
        ...c,
        suggested: {
          ...c.suggested,
          key: sanitizeKey(`${base}_${c.nodeId}`),
        },
      };
    });

    // Recommended first, then preserve discovery order.
    disambiguated.sort((a, b) => {
      if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
      return 0;
    });

    return { params: disambiguated };
  }

  private buildCandidate(
    nodeId: string,
    nodeType: string,
    nodeTitle: string | null,
    inputKey: string,
    rawValue: string | number | boolean,
    recipe: NodeRecipe | undefined,
    inputRecipe: InputRecipe | undefined,
  ): AnalyzedParamCandidate | null {
    // Build the ParamField in two passes: first seed sensible
    // defaults off the raw value's JS type, then layer any curated
    // recipe on top so the recipe wins when present.
    const inferredType: ParamFieldType =
      typeof rawValue === 'string'
        ? 'string'
        : typeof rawValue === 'boolean'
          ? 'boolean'
          : 'number';

    const effectiveType: ParamFieldType = inputRecipe?.type ?? inferredType;

    const labelFromTitle = buildLabelFromTitle(nodeTitle, inputKey);
    const label = inputRecipe?.label ?? labelFromTitle;

    const suggested: ParamField = {
      key: sanitizeKey(inputKey),
      label,
      type: effectiveType,
    };

    // Only attach a default when the graph value is compatible with
    // the declared type. `null` defaults aren't allowed by the schema.
    if (
      effectiveType === 'number' &&
      typeof rawValue === 'number' &&
      Number.isFinite(rawValue)
    ) {
      suggested.default = rawValue;
    } else if (effectiveType === 'string' && typeof rawValue === 'string') {
      suggested.default = rawValue;
    } else if (effectiveType === 'boolean' && typeof rawValue === 'boolean') {
      suggested.default = rawValue;
    }

    if (inputRecipe?.min !== undefined) suggested.min = inputRecipe.min;
    if (inputRecipe?.max !== undefined) suggested.max = inputRecipe.max;
    if (inputRecipe?.step !== undefined) suggested.step = inputRecipe.step;
    if (inputRecipe?.multiline) suggested.multiline = true;

    if (inputRecipe?.enumOptions && inputRecipe.enumOptions.length > 0) {
      suggested.type = 'enum';
      suggested.options = inputRecipe.enumOptions.slice();
      // Ensure the existing value is present in the options list; if
      // not, prepend it so the current graph value isn't lost.
      if (
        typeof rawValue === 'string' &&
        !suggested.options.includes(rawValue)
      ) {
        suggested.options.unshift(rawValue);
      }
    }

    if (effectiveType === 'asset') {
      suggested.assetKind = inputRecipe?.assetKind ?? 'INPUT';
      // Asset fields don't carry a scalar default — the actual asset
      // id is resolved per-job at submit time.
      delete suggested.default;
    }

    const reason =
      inputRecipe?.reason ??
      (recipe ? `${recipe.category}: ${inputKey}` : `${nodeType}.${inputKey}`);

    return {
      nodeId,
      nodeType,
      nodeTitle,
      inputKey,
      currentValue: rawValue,
      suggested,
      recommended: Boolean(inputRecipe?.recommended),
      reason,
    };
  }

  private readNode(raw: unknown): {
    classType: string;
    title: string | null;
    inputs: Record<string, unknown>;
  } | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const node = raw as Record<string, unknown>;
    const classType = node.class_type;
    if (typeof classType !== 'string' || classType.length === 0) return null;
    const inputs =
      node.inputs && typeof node.inputs === 'object' && !Array.isArray(node.inputs)
        ? (node.inputs as Record<string, unknown>)
        : {};
    const meta = (node._meta as { title?: unknown } | undefined) ?? undefined;
    const title =
      meta && typeof meta.title === 'string' && meta.title.length > 0
        ? meta.title
        : null;
    return { classType, title, inputs };
  }
}

function isPrimitive(v: unknown): v is string | number | boolean {
  return (
    typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
  );
}

/**
 * Collapse a string into a legal `ParamField.key`:
 *   - Only `[A-Za-z0-9_]`
 *   - Must start with a letter (prepend `p_` if it doesn't)
 */
function sanitizeKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `p_${cleaned}`;
}

/**
 * Use the user's `_meta.title` when it's present (ComfyUI preserves
 * it across exports) and fall back to a capitalised input key. For
 * CLIPTextEncode this is what lets us auto-label positive/negative
 * prompts distinctly when the user renamed the nodes in ComfyUI.
 */
function buildLabelFromTitle(title: string | null, inputKey: string): string {
  if (title) return title;
  return inputKey.charAt(0).toUpperCase() + inputKey.slice(1).replace(/_/g, ' ');
}
