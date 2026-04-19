// Replace the broken "Hello SDXL" template with two templates
// that use checkpoints actually present on the Cloud Studio ComfyUI.
'use strict';

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

function buildGraph(ckptName) {
  return {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed: 42,
        steps: 20,
        cfg: 7,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckptName } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, low quality', clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'comfyremote' } },
  };
}

const PARAM_SCHEMA = [
  {
    key: 'prompt',
    label: '正向提示词',
    type: 'string',
    required: true,
    multiline: true,
    placeholder: '例如：夕阳下的山景，电影感光线',
    description: '描述你想生成的画面内容，越具体效果越好。建议使用英文关键词以提高稳定性。',
  },
  {
    key: 'negative',
    label: '负向提示词',
    type: 'string',
    multiline: true,
    default: 'blurry, low quality',
    description: '不希望出现在画面中的元素，例如模糊、变形、低质量等。',
  },
  {
    key: 'steps',
    label: '采样步数',
    type: 'number',
    default: 20,
    min: 1,
    max: 80,
    step: 1,
    description: '越多越精细，耗时越长。SDXL 推荐 20–30 步。',
  },
  {
    key: 'cfg',
    label: 'CFG 引导强度',
    type: 'number',
    default: 7,
    min: 1,
    max: 20,
    step: 0.5,
    description: '提示词控制强度。数值越高越贴近提示词，但过高会失真。一般 6–9。',
  },
  {
    key: 'seed',
    label: '随机种子',
    type: 'number',
    default: 42,
    description: '相同种子 + 相同参数可复现同一张图。填 0 让服务端随机。',
  },
];

const PARAM_BINDINGS = [
  { paramKey: 'prompt',   nodeId: '6', inputKey: 'text' },
  { paramKey: 'negative', nodeId: '7', inputKey: 'text' },
  { paramKey: 'steps',    nodeId: '3', inputKey: 'steps' },
  { paramKey: 'cfg',      nodeId: '3', inputKey: 'cfg' },
  { paramKey: 'seed',     nodeId: '3', inputKey: 'seed' },
];

const TEMPLATES = [
  {
    name: '文生图 · Illustrious',
    description: 'Illustrious SDXL 写实/插画模型 · 1024×1024 · Euler 采样 · 入门示例',
    ckptName: 'babesIllustriousBy_v55FP16.safetensors',
  },
  {
    name: '文生图 · 千问 Rapid',
    description: '千问 Rapid AIO 融合模型 · 1024×1024 · Euler 采样 · 速度优先（请合规使用）',
    ckptName: 'Qwen-Rapid-AIO-NSFW-v11.safetensors',
  },
];

(async () => {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' } });
  if (!admin) {
    console.error('[seed] admin@example.com not found — run user seed first');
    process.exit(1);
  }

  // 1. Delete previous broken "Hello SDXL (demo)" that points to sd_xl_base_1.0.
  const broken = await prisma.workflowTemplate.deleteMany({ where: { name: 'Hello SDXL (demo)' } });
  console.log(`[seed] removed ${broken.count} broken template(s)`);

  // 2. Create / upsert the two good ones.
  for (const t of TEMPLATES) {
    const existing = await prisma.workflowTemplate.findFirst({ where: { name: t.name } });
    const data = {
      name: t.name,
      description: t.description,
      graph: buildGraph(t.ckptName),
      paramSchema: PARAM_SCHEMA,
      paramBindings: PARAM_BINDINGS,
      createdById: admin.id,
    };
    if (existing) {
      await prisma.workflowTemplate.update({ where: { id: existing.id }, data });
      console.log(`[seed] updated ${existing.id}: ${t.name}`);
    } else {
      const created = await prisma.workflowTemplate.create({ data });
      console.log(`[seed] created ${created.id}: ${t.name}`);
    }
  }

  const all = await prisma.workflowTemplate.findMany({ select: { id: true, name: true, isActive: true } });
  console.log('[seed] final list:');
  for (const r of all) console.log(`  - ${r.id} ${r.isActive ? '' : '(inactive) '}${r.name}`);

  await prisma.$disconnect();
})().catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
