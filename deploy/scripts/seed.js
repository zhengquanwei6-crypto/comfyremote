// One-off seeder for the production VPS.
// Run inside comfyremote_api container:
//   docker cp deploy/scripts/seed.js comfyremote_api:/tmp/seed.js
//   docker exec -w /app comfyremote_api node /tmp/seed.js
'use strict';

const { hash, Algorithm } = require('@node-rs/argon2');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const USERS = [
  {
    email: process.env.SEED_ADMIN_EMAIL,
    password: process.env.SEED_ADMIN_PASSWORD,
    displayName: process.env.SEED_ADMIN_DISPLAY_NAME ?? 'Admin',
    role: 'ADMIN',
  },
].filter((u) => u.email && u.password);

async function hashPassword(plain) {
  return hash(plain, {
    algorithm: Algorithm.Argon2id,
    memoryCost: Number(process.env.PASSWORD_ARGON2_MEMORY_KIB ?? 19456),
    timeCost: Number(process.env.PASSWORD_ARGON2_ITERATIONS ?? 2),
    parallelism: Number(process.env.PASSWORD_ARGON2_PARALLELISM ?? 1),
  });
}

async function ensureUser({ email, password, displayName, role }) {
  const lower = email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: lower } });
  if (existing) {
    if (existing.role !== role) {
      await prisma.user.update({ where: { id: existing.id }, data: { role } });
    }
    console.log(`[seed] exists: ${lower} (role=${role})`);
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
  console.log(`[seed] created: ${lower} (role=${role})`);
  return created.id;
}

(async () => {
  if (USERS.length === 0) {
    throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required.');
  }
  for (const u of USERS) await ensureUser(u);
  console.log('[seed] done');
})()
  .catch((e) => { console.error('[seed] failed:', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
