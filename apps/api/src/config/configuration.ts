import { envSchema, type AppEnv } from './env.schema';

export function validate(raw: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '<root>'}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Environment validation failed. Fix .env and restart.\n${issues}`,
    );
  }
  return parsed.data;
}
