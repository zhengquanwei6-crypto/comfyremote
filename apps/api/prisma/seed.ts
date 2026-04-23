import { Algorithm, hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

async function hashPassword(plain: string): Promise<string> {
  return hash(plain, {
    algorithm: Algorithm.Argon2id,
    memoryCost: Number(process.env.PASSWORD_ARGON2_MEMORY_KIB ?? 19456),
    timeCost: Number(process.env.PASSWORD_ARGON2_ITERATIONS ?? 2),
    parallelism: Number(process.env.PASSWORD_ARGON2_PARALLELISM ?? 1),
  });
}

async function ensureUser(
  email: string,
  password: string,
  displayName: string,
  role: 'USER' | 'ADMIN',
): Promise<string> {
  const lower = email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: lower } });
  if (existing) {
    if (existing.role !== role) {
      await prisma.user.update({ where: { id: existing.id }, data: { role } });
    }
    console.log(`[seed] user already exists: ${lower} (role=${role})`);
    return existing.id;
  }
  const created = await prisma.user.create({
    data: {
      email: lower,
      passwordHash: await hashPassword(password),
      displayName,
      role,
    },
  });
  console.log(`[seed] created user: ${lower} (role=${role})`);
  return created.id;
}

async function ensureSampleTemplate(adminId: string): Promise<void> {
  const existing = await prisma.workflowTemplate.findFirst({
    where: { name: 'Hello SDXL (demo)' },
  });
  if (existing) {
    console.log(`[seed] sample workflow already exists: ${existing.id}`);
    return;
  }
  const template = await prisma.workflowTemplate.create({
    data: {
      name: 'Hello SDXL (demo)',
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
        {
          key: 'prompt',
          label: 'Prompt',
          type: 'string',
          required: true,
          multiline: true,
          placeholder: 'A scenic view of mountains at sunset',
        },
        { key: 'steps', label: 'Steps', type: 'number', default: 20, min: 1, max: 80, step: 1 },
        { key: 'seed', label: 'Seed', type: 'number', default: 42 },
      ],
      paramBindings: [
        { paramKey: 'prompt', nodeId: '6', inputKey: 'text' },
        { paramKey: 'steps', nodeId: '3', inputKey: 'steps' },
        { paramKey: 'seed', nodeId: '3', inputKey: 'seed' },
      ],
      createdById: adminId,
    },
  });
  console.log(`[seed] created sample workflow template: ${template.id}`);
}

async function ensureAppVersion(adminId: string): Promise<void> {
  const minVersion = process.env.SEED_APP_MIN_VERSION;
  const downloadUrl = process.env.SEED_APP_DOWNLOAD_URL;
  if (!minVersion || !downloadUrl) {
    console.log('[seed] app_version skipped; set SEED_APP_MIN_VERSION and SEED_APP_DOWNLOAD_URL to seed legacy update settings.');
    return;
  }

  const key = 'app_version';
  const value = {
    minVersion,
    downloadUrl,
  };
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value, updatedById: adminId },
    update: { value, updatedById: adminId },
  });
  console.log(`[seed] app_version set: minVersion=${value.minVersion} downloadUrl=${value.downloadUrl}`);
}

async function main(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required for prisma seed.');
  }
  const adminId = await ensureUser(ADMIN_EMAIL, ADMIN_PASSWORD, 'Admin', 'ADMIN');
  await ensureSampleTemplate(adminId);
  await ensureAppVersion(adminId);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error('[seed] failed:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
