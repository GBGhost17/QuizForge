import { resolve } from 'node:path';
import { z } from 'zod';
import { DEV_JWT_SECRET } from '../modules/auth/auth.constants';

/**
 * Production must never run with the committed development secret or a placeholder.
 * Randomly generated secrets are extremely unlikely to match these patterns.
 */
function isPlaceholderSecret(secret: string): boolean {
  return (
    secret === DEV_JWT_SECRET ||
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

function isProductionCallback(value: string): boolean {
  if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false;

  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/\.$/, '');
    return (
      !url.username &&
      !url.password &&
      !value.includes('#') &&
      hostname !== 'localhost' &&
      !hostname.endsWith('.localhost') &&
      hostname !== '0.0.0.0' &&
      !hostname.startsWith('127.') &&
      hostname !== '[::]' &&
      hostname !== '[::1]' &&
      !hostname.startsWith('[::ffff:7f')
    );
  } catch {
    return false;
  }
}

const productionGoogleSchema = z.object({
  GOOGLE_CLIENT_ID: z
    .string({ required_error: 'is required in production' })
    .regex(
      /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i,
      'must be a Google OAuth web client ID',
    ),
  GOOGLE_CLIENT_SECRET: z
    .string({ required_error: 'is required in production' })
    .refine(
      (secret) =>
        /^[a-z0-9_-]{16,}$/i.test(secret) &&
        !isPlaceholderSecret(secret) &&
        !/^(?:gocspx[_-])?(?:placeholder|example|dummy|fake|your[_-]|replace[_-])/i.test(secret),
      'must be a non-placeholder Google OAuth client secret',
    ),
  GOOGLE_CALLBACK_URL: z
    .string({ required_error: 'is required in production' })
    .refine(
      isProductionCallback,
      'must be an absolute HTTPS URL without credentials, fragments or a loopback host',
    ),
});

export function parseProductionGoogleEnv(input: unknown): z.infer<typeof productionGoogleSchema> {
  const parsed = productionGoogleSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatEnvIssues(parsed.error)}`);
  }
  return parsed.data;
}

/** Format issues as `NAME: reason` only — never include the received value of a secret. */
export function formatEnvIssues(error: z.ZodError): string {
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
  if (parsed.data.NODE_ENV === 'production') parseProductionGoogleEnv(process.env);
  return parsed.data;
}
