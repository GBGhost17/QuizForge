import { resolve } from 'node:path';
import { z } from 'zod';
import { DEFAULT_JWT_SECRET } from '../modules/auth/auth.constants';

/**
 * Production must never run with the committed development secret or a placeholder.
 * Randomly generated secrets are extremely unlikely to match these patterns.
 */
function isPlaceholderSecret(secret: string): boolean {
  return (
    secret === DEFAULT_JWT_SECRET ||
    /\b(placeholder|changeme|change[_-]?me|your[_-]?secret|example)\b/i.test(secret) ||
    /change[_-]?in[_-]?production/i.test(secret)
  );
}

export const EnvSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'], {
        errorMap: () => ({ message: 'must be development, test or production' }),
      })
      .default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    DATABASE_URL: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(1, 'must not be empty').optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;

    if (!env.JWT_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'is required when NODE_ENV is production',
      });
      return;
    }
    if (env.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'must contain at least 32 characters in production',
      });
    }
    if (isPlaceholderSecret(env.JWT_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'must not be a placeholder or development secret in production',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** Format issues as `NAME: reason` only — never include the received value of a secret. */
function formatEnvIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
    .join('; ');
}

/**
 * Loads the repo-root `.env` for local development when present (Node's built-in loader),
 * then validates the environment before the Nest application is created or started.
 * In CI/production, variables come from the real environment.
 */
export function loadEnv(): Env {
  try {
    process.loadEnvFile(resolve(process.cwd(), '../../.env'));
  } catch {
    // No local .env file: rely on the process environment.
  }
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatEnvIssues(parsed.error)}`);
  }
  return parsed.data;
}
