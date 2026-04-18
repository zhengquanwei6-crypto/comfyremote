/**
 * Import a ComfyUI API-format workflow into the ComfyRemote database as a
 * reusable `WorkflowTemplate`, bound to admin ownership.
 *
 * Usage (from repo root):
 *   pnpm --filter @comfyremote/api run import-workflow -- \
 *     --graph ./QWAPI.json \
 *     --spec  ./examples/qwapi.spec.json \
 *     --name  "QWAPI txt2img" \
 *     --description "Qwen-Rapid-AIO NSFW text-to-image"
 *
 * The spec file describes the user-facing form fields AND where each one
 * writes into the raw ComfyUI graph, for example:
 *
 * {
 *   "params": [
 *     { "key": "prompt", "label": "Prompt", "type": "string", "multiline": true,
 *       "required": true, "bind": { "node": "6", "input": "text" } },
 *     { "key": "steps", "label": "Steps", "type": "number",
 *       "min": 1, "max": 80, "step": 1, "default": 20,
 *       "bind": { "node": "3", "input": "steps" } }
 *   ]
 * }
 *
 * The importer converts the spec into the frozen pair `paramSchema` +
 * `paramBindings` expected by the API, validates against the shared Zod
 * schemas, and upserts by (owner, name). On update, the version bumps
 * whenever any core field (graph / paramSchema / paramBindings) changes —
 * same rule as the HTTP WorkflowService, so everything stays in sync.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  createWorkflowTemplateDtoSchema,
  paramBindingsSchema,
  paramSchemaSchema,
  workflowGraphSchema,
  type ParamField,
  type ParamBinding,
} from '@comfyremote/shared';
import { PrismaClient, Prisma } from '@prisma/client';

/**
 * Cast a validated JSON-shaped value to the input type Prisma accepts for
 * `Json` columns. The Zod schemas above already guarantee the value is plain
 * JSON (no undefined, functions, bigints, etc.), so this is a safe bridge.
 */
function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

interface SpecBinding {
  node: string;
  input: string;
}

interface SpecParam extends Omit<ParamField, 'type'> {
  type: ParamField['type'];
  bind: SpecBinding;
}

interface Spec {
  params: SpecParam[];
}

interface Args {
  graphPath: string;
  specPath: string;
  name: string;
  description: string | null;
  adminEmail: string;
}

function parseArgs(argv: string[]): Args {
  let graphPath: string | undefined;
  let specPath: string | undefined;
  let name: string | undefined;
  let description: string | null = null;
  let adminEmail = 'admin@example.com';

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[i + 1];
      if (v === undefined) {
        throw new Error(`missing value after ${a}`);
      }
      i += 1;
      return v;
    };
    switch (a) {
      case '--graph':
        graphPath = next();
        break;
      case '--spec':
        specPath = next();
        break;
      case '--name':
        name = next();
        break;
      case '--description':
        description = next();
        break;
      case '--admin-email':
        adminEmail = next();
        break;
      case '-h':
      case '--help':
        // eslint-disable-next-line no-console
        console.log(
          'Usage: import-workflow --graph <path> --spec <path> --name <name> [--description <desc>] [--admin-email <email>]',
        );
        process.exit(0);
        break;
      default:
        throw new Error(`unknown argument: ${a}`);
    }
  }

  if (!graphPath) throw new Error('--graph <path> is required');
  if (!specPath) throw new Error('--spec <path> is required');
  if (!name) throw new Error('--name <name> is required');

  return { graphPath, specPath, name, description, adminEmail };
}

function loadJson<T>(path: string): T {
  const abs = resolve(process.cwd(), path);
  const raw = readFileSync(abs, 'utf8');
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new Error(`failed to parse ${path}: ${(err as Error).message}`);
  }
}

function specToSchemaAndBindings(spec: Spec): {
  paramSchema: ParamField[];
  paramBindings: ParamBinding[];
} {
  if (!Array.isArray(spec.params) || spec.params.length === 0) {
    throw new Error('spec.params must be a non-empty array');
  }

  const paramSchema: ParamField[] = [];
  const paramBindings: ParamBinding[] = [];

  for (const p of spec.params) {
    if (!p.bind || !p.bind.node || !p.bind.input) {
      throw new Error(`param "${p.key}" is missing "bind": { node, input }`);
    }
    const { bind, ...rest } = p;
    paramSchema.push(rest as ParamField);
    paramBindings.push({
      paramKey: rest.key,
      nodeId: bind.node,
      inputKey: bind.input,
    });
  }

  return { paramSchema, paramBindings };
}

function isGraphChange(
  prev: unknown,
  nextValue: unknown,
): boolean {
  return JSON.stringify(prev) !== JSON.stringify(nextValue);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  const graph = workflowGraphSchema.parse(loadJson<unknown>(args.graphPath));
  const spec = loadJson<Spec>(args.specPath);
  const { paramSchema, paramBindings } = specToSchemaAndBindings(spec);

  // Validate the full DTO once, same rule as the HTTP endpoint.
  const dto = createWorkflowTemplateDtoSchema.parse({
    name: args.name,
    description: args.description ?? undefined,
    graph,
    paramSchema: paramSchemaSchema.parse(paramSchema),
    paramBindings: paramBindingsSchema.parse(paramBindings),
  });

  const prisma = new PrismaClient();
  try {
    const admin = await prisma.user.findUnique({
      where: { email: args.adminEmail.toLowerCase() },
    });
    if (!admin) {
      throw new Error(
        `admin user not found: ${args.adminEmail}. Seed the DB first (pnpm prisma:seed).`,
      );
    }
    if (admin.role !== 'ADMIN') {
      throw new Error(
        `user ${args.adminEmail} is not an ADMIN (role=${admin.role}).`,
      );
    }

    const existing = await prisma.workflowTemplate.findFirst({
      where: { name: dto.name, createdById: admin.id },
      orderBy: { updatedAt: 'desc' },
    });

    if (!existing) {
      const created = await prisma.workflowTemplate.create({
        data: {
          name: dto.name,
          description: dto.description ?? null,
          version: 1,
          isActive: true,
          graph: asJson(dto.graph),
          paramSchema: asJson(dto.paramSchema),
          paramBindings: asJson(dto.paramBindings),
          createdById: admin.id,
        },
      });
      // eslint-disable-next-line no-console
      console.log(
        `[import-workflow] created id=${created.id} name="${created.name}" v${created.version}`,
      );
      return;
    }

    const coreChanged =
      isGraphChange(existing.graph, dto.graph) ||
      isGraphChange(existing.paramSchema, dto.paramSchema) ||
      isGraphChange(existing.paramBindings, dto.paramBindings);

    const updated = await prisma.workflowTemplate.update({
      where: { id: existing.id },
      data: {
        description: dto.description ?? null,
        graph: asJson(dto.graph),
        paramSchema: asJson(dto.paramSchema),
        paramBindings: asJson(dto.paramBindings),
        isActive: true,
        version: coreChanged ? existing.version + 1 : existing.version,
      },
    });
    // eslint-disable-next-line no-console
    console.log(
      `[import-workflow] updated id=${updated.id} name="${updated.name}" v${updated.version}${
        coreChanged ? ' (core changed, version bumped)' : ' (metadata only)'
      }`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[import-workflow] failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
