// Seed the TYNEW img2img (Qwen Image Edit) workflow as a template.
// Exposes 8 user-editable params; the graph below keeps the rest as-is.
'use strict';

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const TEMPLATE_NAME = '图生图 · 千问图像编辑';

// Full ComfyUI graph. `78.image`, `119.prompt`, `77.prompt`, `117.value`,
// `124.int`, `93.megapixels`, `121.denoise`, `66.shift` are overwritten
// per-job via paramBindings. Keep placeholder values here so the graph is
// still valid if someone previews it raw.
const GRAPH = {
  '8': {
    inputs: { samples: ['121', 1], vae: ['118', 2] },
    class_type: 'VAEDecode',
    _meta: { title: 'VAE\u89e3\u7801' },
  },
  '66': {
    inputs: { shift: 3, model: ['103', 0] },
    class_type: 'ModelSamplingAuraFlow',
    _meta: { title: '\u6a21\u578b\u91c7\u6837\u7b97\u6cd5AuraFlow' },
  },
  '75': {
    inputs: { strength: 1, model: ['66', 0] },
    class_type: 'CFGNorm',
    _meta: { title: 'CFG \u5e38\u89c4\u6a21\u5f0f' },
  },
  '77': {
    inputs: {
      prompt: 'ugly, blurry, distorted, artifacts, bad, wrong, low quality',
      clip: ['103', 1],
      vae: ['118', 2],
      image: ['78', 0],
    },
    class_type: 'TextEncodeQwenImageEdit',
    _meta: { title: '\u5343\u95ee\u56fe\u50cf\u6587\u5b57\u7f16\u8f91' },
  },
  '78': {
    inputs: { image: 'placeholder.png' },
    class_type: 'LoadImage',
    _meta: { title: '\u52a0\u8f7d\u56fe\u50cf' },
  },
  '88': {
    inputs: { pixels: ['93', 0], vae: ['118', 2] },
    class_type: 'VAEEncode',
    _meta: { title: 'VAE\u7f16\u7801' },
  },
  '93': {
    inputs: {
      upscale_method: 'lanczos',
      megapixels: 1,
      resolution_steps: 1,
      image: ['78', 0],
    },
    class_type: 'ImageScaleToTotalPixels',
    _meta: { title: '\u7f29\u653e\u56fe\u50cf\uff08\u50cf\u7d20\uff09' },
  },
  '102': {
    inputs: {
      filename: '%time_%basemodelname_%seed',
      path: 'qwen_edit/%date',
      extension: 'webp',
      lossless_webp: false,
      quality_jpeg_or_webp: 100,
      optimize_png: false,
      embed_workflow: true,
      save_workflow_as_json: false,
      counter: 0,
      time_format: '%Y-%m-%d-%H%M%S',
      show_preview: true,
      images: ['8', 0],
      metadata: ['106', 0],
    },
    class_type: 'Image Saver Simple',
    _meta: { title: 'Image Saver Simple' },
  },
  '103': {
    inputs: {
      PowerLoraLoaderHeaderWidget: { type: 'PowerLoraLoaderHeaderWidget' },
      lora_1: { on: false, lora: 'qwen_edit\\next-scene_lora-v2-3000.safetensors', strength: 1 },
      '\u2795 Add Lora': '',
      model: ['118', 0],
      clip: ['118', 1],
    },
    class_type: 'Power Lora Loader (rgthree)',
    _meta: { title: '\u6743\u91cdLora\u52a0\u8f7d\u5668' },
  },
  '106': {
    inputs: {
      modelname: ['123', 0],
      positive: 'unknown',
      negative: 'unknown',
      width: 512,
      height: 512,
      seed_value: ['117', 0],
      steps: ['124', 0],
      cfg: 1,
      sampler_name: 'euler',
      scheduler_name: 'beta57',
      denoise: 1,
      clip_skip: 0,
      additional_hashes: '',
      download_civitai_data: true,
      easy_remix: true,
      custom: '',
    },
    class_type: 'Image Saver Metadata',
    _meta: { title: 'Image Saver Metadata' },
  },
  '117': {
    inputs: { value: 0 },
    class_type: 'PrimitiveInt',
    _meta: { title: 'Seed' },
  },
  '118': {
    inputs: { ckpt_name: 'Qwen-Rapid-AIO-NSFW-v11.safetensors' },
    class_type: 'CheckpointLoaderSimple',
    _meta: { title: 'Checkpoint\u5927\u6a21\u578b\u52a0\u8f7d\u5668(\u7b80\u6613)' },
  },
  '119': {
    inputs: {
      prompt: '',
      clip: ['103', 1],
      vae: ['118', 2],
      image1: ['78', 0],
    },
    class_type: 'TextEncodeQwenImageEditPlus',
    _meta: { title: '\u5343\u95ee\u56fe\u50cf\u6587\u5b57\u7f16\u8f91-\u5f3a\u5316\u7248' },
  },
  '121': {
    inputs: {
      eta: 0.5,
      sampler_name: 'linear/euler',
      scheduler: 'simple',
      steps: ['124', 0],
      steps_to_run: -1,
      denoise: 1,
      cfg: 1,
      seed: ['117', 0],
      sampler_mode: 'standard',
      bongmath: true,
      model: ['75', 0],
      positive: ['119', 0],
      negative: ['77', 0],
      latent_image: ['88', 0],
    },
    class_type: 'ClownsharKSampler_Beta',
    _meta: { title: 'ClownShark\u91c7\u6837\u5668\uff08Beta\uff09' },
  },
  '123': {
    inputs: { value: ['118', 0] },
    class_type: 'Any to String (Image Saver)',
    _meta: { title: 'Any to String (Image Saver)' },
  },
  '124': {
    inputs: { int: 6 },
    class_type: 'Int Literal (Image Saver)',
    _meta: { title: 'Int Literal (Image Saver)' },
  },
};

const PARAM_SCHEMA = [
  {
    key: 'image',
    label: '原始图片',
    type: 'asset',
    required: true,
    assetKind: 'INPUT',
    description: '上传你想要编辑的图片（PNG / JPEG / WebP）。',
  },
  {
    key: 'prompt',
    label: '编辑指令',
    type: 'string',
    required: true,
    multiline: true,
    placeholder: '例如：把背景换成夕阳海滩',
    description: '用自然语言描述想要的修改。千问图像编辑模型支持中文与英文混合输入。',
  },
  {
    key: 'negative',
    label: '负向提示词',
    type: 'string',
    multiline: true,
    default: 'ugly, blurry, distorted, artifacts, bad, wrong, low quality',
    description: '不希望出现的元素，如畸形、模糊、低质量等。',
  },
  {
    key: 'steps',
    label: '采样步数',
    type: 'number',
    default: 6,
    min: 1,
    max: 40,
    step: 1,
    description: '千问 Rapid 默认 6 步。提高可增细节，降低则更快。',
  },
  {
    key: 'denoise',
    label: '重绘强度',
    type: 'number',
    default: 1,
    min: 0,
    max: 1,
    step: 0.05,
    description: '1.0 = 完全按提示重绘；越低越保留原图结构。',
  },
  {
    key: 'megapixels',
    label: '分辨率（百万像素）',
    type: 'number',
    default: 1,
    min: 0.25,
    max: 4,
    step: 0.25,
    description: '将原图缩放到指定的总像素数再编码。1 MP ≈ 1024×1024。',
  },
  {
    key: 'shift',
    label: '模型 Shift',
    type: 'number',
    default: 3,
    min: 1,
    max: 10,
    step: 0.5,
    description: 'AuraFlow 采样 shift 系数。越高对比越强、越锐利。',
  },
  {
    key: 'seed',
    label: '随机种子',
    type: 'number',
    default: 0,
    description: '填 0 表示服务端随机；固定整数可复现同一结果。',
  },
];

const PARAM_BINDINGS = [
  { paramKey: 'image',      nodeId: '78',  inputKey: 'image' },
  { paramKey: 'prompt',     nodeId: '119', inputKey: 'prompt' },
  { paramKey: 'negative',   nodeId: '77',  inputKey: 'prompt' },
  { paramKey: 'seed',       nodeId: '117', inputKey: 'value' },
  { paramKey: 'steps',      nodeId: '124', inputKey: 'int' },
  { paramKey: 'denoise',    nodeId: '121', inputKey: 'denoise' },
  { paramKey: 'megapixels', nodeId: '93',  inputKey: 'megapixels' },
  { paramKey: 'shift',      nodeId: '66',  inputKey: 'shift' },
];

(async () => {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' } });
  if (!admin) {
    console.error('[seed] admin@example.com not found — run user seed first');
    process.exit(1);
  }

  const existing = await prisma.workflowTemplate.findFirst({ where: { name: TEMPLATE_NAME } });
  const data = {
    name: TEMPLATE_NAME,
    description: '千问 Rapid 图生图编辑 · 上传图片并用自然语言描述修改内容，模型会重新生成对应画面。',
    graph: GRAPH,
    paramSchema: PARAM_SCHEMA,
    paramBindings: PARAM_BINDINGS,
    createdById: admin.id,
  };
  if (existing) {
    await prisma.workflowTemplate.update({ where: { id: existing.id }, data });
    console.log(`[seed] updated ${existing.id}: ${TEMPLATE_NAME}`);
  } else {
    const created = await prisma.workflowTemplate.create({ data });
    console.log(`[seed] created ${created.id}: ${TEMPLATE_NAME}`);
  }

  const all = await prisma.workflowTemplate.findMany({
    select: { id: true, name: true, isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  console.log('[seed] final list:');
  for (const r of all) console.log(`  - ${r.id} ${r.isActive ? '' : '(inactive) '}${r.name}`);

  await prisma.$disconnect();
})().catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
