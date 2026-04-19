import { z } from 'zod';

// ---------- helpers ----------

const stringToBoolean = z.preprocess((v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const n = v.toLowerCase().trim();
    if (['true', '1', 'yes', 'on'].includes(n)) return true;
    if (['false', '0', 'no', 'off'].includes(n)) return false;
  }
  return v;
}, z.boolean());

// ---------- paramSchema ----------

export const PARAM_FIELD_TYPES = [
  'string',
  'number',
  'boolean',
  'enum',
  'asset',
] as const;
export const paramFieldTypeSchema = z.enum(PARAM_FIELD_TYPES);
export type ParamFieldType = z.infer<typeof paramFieldTypeSchema>;

export const paramFieldSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .max(64)
      .regex(
        /^[a-zA-Z][a-zA-Z0-9_]*$/,
        'key must match /^[a-zA-Z][a-zA-Z0-9_]*$/',
      ),
    label: z.string().min(1).max(120),
    type: paramFieldTypeSchema,
    required: z.boolean().optional(),
    default: z.union([z.string(), z.number(), z.boolean()]).optional(),
    description: z.string().max(500).optional(),
    placeholder: z.string().max(120).optional(),
    multiline: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().optional(),
    options: z.array(z.string().min(1)).optional(),
    assetKind: z.enum(['INPUT', 'MASK']).optional(),
  })
  .strict();
export type ParamField = z.infer<typeof paramFieldSchema>;

export const paramSchemaSchema = z
  .array(paramFieldSchema)
  .max(50)
  .superRefine((fields, ctx) => {
    const keys = new Set<string>();
    fields.forEach((f, i) => {
      if (keys.has(f.key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, 'key'],
          message: `duplicate param key "${f.key}"`,
        });
      }
      keys.add(f.key);
      if (f.type === 'enum' && (!f.options || f.options.length === 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, 'options'],
          message: `enum field "${f.key}" must have non-empty options`,
        });
      }
      if (f.type === 'asset' && !f.assetKind) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, 'assetKind'],
          message: `asset field "${f.key}" must specify assetKind (INPUT|MASK)`,
        });
      }
    });
  });
export type ParamSchema = z.infer<typeof paramSchemaSchema>;

// ---------- paramBindings ----------

export const paramBindingSchema = z
  .object({
    paramKey: z.string().min(1),
    nodeId: z.string().min(1),
    inputKey: z.string().min(1),
  })
  .strict();
export type ParamBinding = z.infer<typeof paramBindingSchema>;

export const paramBindingsSchema = z.array(paramBindingSchema).max(200);
export type ParamBindings = z.infer<typeof paramBindingsSchema>;

// ---------- graph ----------

export const workflowGraphSchema = z.record(z.string(), z.unknown());
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>;

// ---------- DTOs ----------

const crossCheckBindings = (
  dto: { paramSchema?: ParamSchema; paramBindings?: ParamBindings },
  ctx: z.RefinementCtx,
): void => {
  if (!dto.paramSchema || !dto.paramBindings) return;
  const keys = new Set(dto.paramSchema.map((p) => p.key));
  dto.paramBindings.forEach((b, i) => {
    if (!keys.has(b.paramKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paramBindings', i, 'paramKey'],
        message: `paramBinding references unknown paramKey "${b.paramKey}"`,
      });
    }
  });
};

export const createWorkflowTemplateDtoSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    graph: workflowGraphSchema,
    paramSchema: paramSchemaSchema,
    paramBindings: paramBindingsSchema,
  })
  .strict()
  .superRefine((dto, ctx) => crossCheckBindings(dto, ctx));
export type CreateWorkflowTemplateDto = z.infer<
  typeof createWorkflowTemplateDtoSchema
>;

export const updateWorkflowTemplateDtoSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    graph: workflowGraphSchema.optional(),
    paramSchema: paramSchemaSchema.optional(),
    paramBindings: paramBindingsSchema.optional(),
    isActive: z.boolean().optional(),
    isShared: z.boolean().optional(),
  })
  .strict()
  .superRefine((dto, ctx) => crossCheckBindings(dto, ctx));
export type UpdateWorkflowTemplateDto = z.infer<
  typeof updateWorkflowTemplateDtoSchema
>;

export const listWorkflowTemplatesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).optional(),
    includeInactive: stringToBoolean.optional().default(false),
  })
  .strict();
export type ListWorkflowTemplatesQuery = z.infer<
  typeof listWorkflowTemplatesQuerySchema
>;

// ---------- Response types ----------

export interface WorkflowTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  version: number;
  isActive: boolean;
  isShared: boolean;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowTemplateDetail extends WorkflowTemplateSummary {
  graph: WorkflowGraph;
  paramSchema: ParamSchema;
  paramBindings: ParamBindings;
}

export interface ListWorkflowTemplatesResponse {
  items: WorkflowTemplateSummary[];
  nextCursor: string | null;
}

// ---------- Analyze (custom upload) ----------

/**
 * Request body for `POST /workflows/analyze`. The server inspects the
 * raw ComfyUI graph JSON and returns a list of candidate params the
 * user can pick from when creating a template. We keep the payload
 * deliberately simple — the client streams the exact object exported
 * from ComfyUI "Save (API Format)".
 */
export const analyzeWorkflowDtoSchema = z
  .object({
    graph: workflowGraphSchema,
  })
  .strict();
export type AnalyzeWorkflowDto = z.infer<typeof analyzeWorkflowDtoSchema>;

/**
 * One detected input on one node, surfaced to the client so the user
 * can decide whether to expose it as an editable parameter.
 *
 * - `nodeId` / `nodeType` / `nodeTitle`: lets the client render "Where
 *   in the graph does this knob live?" — the title comes from the
 *   optional ComfyUI `_meta.title` override, otherwise null.
 * - `inputKey`: the raw key on `node.inputs` the param binds to.
 * - `currentValue`: whatever the uploaded graph already had; we use it
 *   as the param's `default` unless the user overrides it.
 * - `suggested`: a fully-formed `ParamField` the server proposes. The
 *   client is free to edit label/key/type/etc. before submitting.
 * - `recommended`: `true` when this input is one of the "obvious"
 *   things users almost always edit (prompts, seed, steps, cfg,
 *   dimensions …). The mobile UI starts these toggled on.
 * - `reason`: short human-readable explanation ("常见采样参数",
 *   "文本提示词" …) shown under each candidate.
 */
export interface AnalyzedParamCandidate {
  nodeId: string;
  nodeType: string;
  nodeTitle: string | null;
  inputKey: string;
  currentValue: string | number | boolean;
  suggested: ParamField;
  recommended: boolean;
  reason: string;
}

export interface AnalyzeWorkflowResponse {
  params: AnalyzedParamCandidate[];
}
