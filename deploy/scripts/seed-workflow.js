// Seed a sample workflow template on the production DB.
// Run from inside comfyremote_api container:
//   docker cp deploy/scripts/seed-workflow.js comfyremote_api:/app/seed-workflow.js
//   docker exec -w /app comfyremote_api node seed-workflow.js
'use strict';

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const TEMPLATE_NAME = 'Hello SDXL (demo)';

(async () => {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' } });
  if (!admin) {
    console.error('[seed] admin@example.com not found — run user seed first');
    process.exit(1);
  }

  const existing = await prisma.workflowTemplate.findFirst({ where: { name: TEMPLATE_NAME } });
  if (existing) {
    console.log(`[seed] template already exists: ${existing.id}`);
    await prisma.$disconnect();
    return;
  }

  const template = await prisma.workflowTemplate.create({
    data: {
      name: TEMPLATE_NAME,
      description: 'Minimal demo template for smoke-testing the full pipeline.',
      graph: {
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
        '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' } },
        '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
        '6': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
        '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, low quality', clip: ['4', 1] } },
        '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
        '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'comfyremote' } },
      },
      paramSchema: [
        { key: 'prompt', label: 'Prompt', type: 'string', required: true, multiline: true, placeholder: 'A scenic view of mountains at sunset' },
        { key: 'steps',  label: 'Steps',  type: 'number', default: 20, min: 1, max: 80, step: 1 },
        { key: 'seed',   label: 'Seed',   type: 'number', default: 42 },
      ],
      paramBindings: [
        { paramKey: 'prompt', nodeId: '6', inputKey: 'text' },
        { paramKey: 'steps',  nodeId: '3', inputKey: 'steps' },
        { paramKey: 'seed',   nodeId: '3', inputKey: 'seed' },
      ],
      createdById: admin.id,
    },
  });
  console.log(`[seed] created template ${template.id}: ${template.name}`);
  await prisma.$disconnect();
})().catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
