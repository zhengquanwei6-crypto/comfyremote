const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');

async function makePayload(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    planTier: user.planTier,
    planExpiresAt: user.planExpiresAt ? user.planExpiresAt.toISOString() : null,
    isActive: user.isActive,
    capabilities: { canSubmitCustomNodes: false },
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { role: 'ADMIN' },
          { planTier: 'PRO_INTERNAL' },
          { planTier: 'PRO_ADVANCED' },
          { planTier: 'FREE' },
        ],
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        planTier: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        planExpiresAt: true,
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });

    const pick = {
      admin: users.find((u) => u.role === 'ADMIN'),
      advanced: users.find((u) => u.role !== 'ADMIN' && u.planTier === 'PRO_ADVANCED'),
      pro: users.find((u) => u.role !== 'ADMIN' && u.planTier === 'PRO_INTERNAL'),
      free: users.find((u) => u.role !== 'ADMIN' && u.planTier === 'FREE'),
    };

    const out = {};
    for (const [key, user] of Object.entries(pick)) {
      if (!user) {
        out[key] = { found: false };
        continue;
      }
      const token = jwt.sign(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
          typ: 'access',
        },
        process.env.JWT_ACCESS_SECRET,
        { expiresIn: Number(process.env.JWT_ACCESS_TTL_SEC || 900) },
      );
      const res = await fetch('http://localhost:4000/api/v1/ai/entitlement', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      out[key] = {
        found: true,
        email: user.email,
        role: user.role,
        planTier: user.planTier,
        status: res.status,
        available: json?.data?.available,
        reason: json?.data?.reason ?? null,
        quota: json?.data?.quota
          ? {
              planTier: json.data.quota.planTier,
              dailyRequestsLimit: json.data.quota.dailyRequestsLimit,
              dailyTokensLimit: json.data.quota.dailyTokensLimit,
            }
          : null,
        models: (json?.data?.models || []).map((m) => ({ id: m.id, tier: m.tier })),
      };
    }

    console.log(JSON.stringify(out, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
