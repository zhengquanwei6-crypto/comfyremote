import { z } from 'zod';

const booleanFromString = z.preprocess((v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const n = v.toLowerCase().trim();
    if (['1', 'true', 'yes', 'on'].includes(n)) return true;
    if (['0', 'false', 'no', 'off'].includes(n)) return false;
  }
  return v;
}, z.boolean());

export const envSchema = z.object({
  // Runtime
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  API_GLOBAL_PREFIX: z.string().default('api/v1'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  PUBLIC_API_BASE_URL: z.string().url().default('http://localhost:4000/api/v1'),

  // Datastore
  DATABASE_URL: z.string().url(),

  // Redis
  REDIS_URL: z.string().url(),

  // JWT
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SEC: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_REFRESH_TTL_SEC: z.coerce.number().int().positive().default(60 * 60 * 24 * 30),

  // Password hashing
  PASSWORD_ARGON2_MEMORY_KIB: z.coerce.number().int().min(8).default(19_456),
  PASSWORD_ARGON2_ITERATIONS: z.coerce.number().int().min(1).default(2),
  PASSWORD_ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),

  // Object storage
  S3_ENDPOINT: z.string().url(),
  S3_PUBLIC_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1).default('comfyremote'),
  S3_FORCE_PATH_STYLE: booleanFromString.default(true),
  S3_PRESIGN_EXPIRES_SEC: z.coerce.number().int().positive().default(900),

  // ComfyUI
  COMFYUI_BASE_URL: z.string().url().default('http://localhost:8188'),
  COMFYUI_WS_URL: z.string().default('ws://localhost:8188/ws'),
  COMFYUI_TIMEOUT_MS: z.coerce.number().int().positive().default(300_000),

  // LLM enhancement (optional; never required for generation)
  LLM_ENABLED: booleanFromString.default(false),
  LLM_PROVIDER: z.enum(['SILICONFLOW', 'GEMINI']).default('SILICONFLOW'),
  SILICONFLOW_API_KEY: z.string().optional(),
  SILICONFLOW_BASE_URL: z.string().url().default('https://api.siliconflow.cn/v1'),
  SILICONFLOW_MODEL: z.string().default('deepseek-ai/DeepSeek-V3.1'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_BASE_URL: z
    .string()
    .url()
    .default('https://generativelanguage.googleapis.com/v1beta'),
  GEMINI_MODEL: z.string().default('gemini-3-flash-preview'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(8_000),

  // Job execution
  JOB_MAX_EXECUTION_MS: z.coerce.number().int().positive().default(10 * 60_000),

  // Upload limits
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().default(50),

  // Rate limit
  RATE_LIMIT_LOGIN_PER_MIN: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_SUBMIT_PER_MIN: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_UPLOAD_PER_MIN: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_PUBLIC_RELEASE_PER_MIN: z.coerce.number().int().positive().default(120),
});

export type AppEnv = z.infer<typeof envSchema>;
