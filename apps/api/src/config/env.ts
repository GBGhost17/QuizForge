import { resolve } from 'node:path';
import { isIP } from 'node:net';
import { z } from 'zod';
import { DEV_JWT_SECRET } from '../modules/auth/auth.constants';

export const LOCAL_WEB_URL = 'http://localhost:5173';

function parseProductionOrigin(value: string): string | undefined {
  if (!/^https:\/\/[^/?#@]+$/i.test(value) || !isProductionWebUrl(value)) return;
  return new URL(value).origin;
}

function isProductionWebUrl(value: string): boolean {
  return /^https:\/\/[^/?#@*]+(?:[/?]|$)/i.test(value) && isProductionCallback(value);
}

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

const nodeEnvSchema = z
  .enum(['development', 'test', 'production'], {
    errorMap: () => ({ message: 'must be development, test or production' }),
  })
  .default('development');

export const JwtEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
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

export const mediaStorageDirSchema = z.string().trim().min(1).default('./storage/media');

const mediaStorageDriverSchema = z.enum(['local', 'supabase']).default('local');

const supabaseStorageSchema = z.object({
  SUPABASE_URL: z
    .string({ required_error: 'is required when MEDIA_STORAGE_DRIVER is supabase' })
    .refine(
      (value) =>
        /^https?:\/\/[^\s\\/?#@*%]+\/?$/i.test(value) && z.string().url().safeParse(value).success,
      'must be an HTTP(S) origin without credentials, a path, query or fragment',
    ),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string({ required_error: 'is required when MEDIA_STORAGE_DRIVER is supabase' })
    .regex(
      /^(?:sb_secret_[a-z0-9_-]{20,}|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)$/i,
      'must be a Supabase secret key or legacy service-role JWT',
    ),
  SUPABASE_STORAGE_BUCKET: z
    .string({ required_error: 'is required when MEDIA_STORAGE_DRIVER is supabase' })
    .regex(/^[a-z0-9][a-z0-9._-]{0,62}$/, 'must be a valid storage bucket name'),
});

export function parseSupabaseStorageEnv(input: unknown, production: boolean) {
  const parsed = supabaseStorageSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatEnvIssues(parsed.error)}`);
  }
  if (production && !/^https:\/\//i.test(parsed.data.SUPABASE_URL)) {
    throw new Error(
      'Invalid environment configuration: SUPABASE_URL: must use HTTPS in production',
    );
  }
  return parsed.data;
}

const booleanEnvSchema = z
  .enum(['true', 'false'], {
    errorMap: () => ({ message: 'must be true or false' }),
  })
  .default('false')
  .transform((value) => value === 'true');

export const EnvSchema = JwtEnvSchema.and(
  z.object({
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().min(1, 'must not be empty').optional(),
    FRONTEND_URL: z.string().optional(),
    DATABASE_URL: z.string({ required_error: 'is required' }).trim().min(1, 'must not be empty'),
    MEDIA_STORAGE_DIR: mediaStorageDirSchema,
    MEDIA_STORAGE_DRIVER: mediaStorageDriverSchema,
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    SUPABASE_STORAGE_BUCKET: z.string().optional(),
    GOOGLE_OAUTH_ENABLED: booleanEnvSchema,
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CALLBACK_URL: z.string().optional(),
    PASSWORD_RESET_EMAIL_ENABLED: booleanEnvSchema,
    TRUST_PROXY: z
      .string()
      .default('false')
      .transform((value) => (value === 'false' ? false : value.split(',').map((ip) => ip.trim())))
      .refine((value) => value === false || value.every((ip) => isIP(ip) !== 0), {
        message: 'must be false or a comma-separated list of trusted proxy IP addresses',
      }),
  }),
)
  .superRefine((env, ctx) => {
    if (env.MEDIA_STORAGE_DRIVER === 'supabase') {
      const supabaseResult = supabaseStorageSchema.safeParse(env);
      if (!supabaseResult.success) {
        supabaseResult.error.issues.forEach((issue) => {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: issue.path,
            message: issue.message,
          });
        });
      } else if (
        env.NODE_ENV === 'production' &&
        !/^https:\/\//i.test(supabaseResult.data.SUPABASE_URL)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SUPABASE_URL'],
          message: 'must use HTTPS in production',
        });
      }
    }
    if (env.GOOGLE_OAUTH_ENABLED) {
      const googleSchema =
        env.NODE_ENV === 'production' ? productionGoogleSchema : googleOAuthSchema;
      const googleResult = googleSchema.safeParse(env);
      if (!googleResult.success) {
        googleResult.error.issues.forEach((issue) => {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: issue.path,
            message: issue.message,
          });
        });
      }
    }
    if (env.PASSWORD_RESET_EMAIL_ENABLED) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PASSWORD_RESET_EMAIL_ENABLED'],
        message: 'cannot be enabled because no mail provider is configured',
      });
    }
    if (env.NODE_ENV !== 'production') return;

    const origins = env.CORS_ORIGIN?.split(',').map((origin) =>
      parseProductionOrigin(origin.trim()),
    );
    if (!origins || origins.some((origin) => !origin) || new Set(origins).size !== origins.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGIN'],
        message: origins
          ? 'must contain unique, non-loopback HTTPS origins without paths, credentials, queries or fragments'
          : 'is required in production',
      });
    }
    if (!env.FRONTEND_URL || !isProductionWebUrl(env.FRONTEND_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['FRONTEND_URL'],
        message: env.FRONTEND_URL
          ? 'must be an absolute HTTPS URL without credentials, fragments or a loopback host'
          : 'is required in production',
      });
    }
  })
  .transform((env) => ({
    ...env,
    CORS_ORIGIN:
      env.NODE_ENV === 'production' && env.CORS_ORIGIN
        ? env.CORS_ORIGIN.split(',')
            .map((origin) => new URL(origin.trim()).origin)
            .join(',')
        : (env.CORS_ORIGIN ?? LOCAL_WEB_URL),
    FRONTEND_URL: env.FRONTEND_URL ?? LOCAL_WEB_URL,
  }));

export type Env = z.infer<typeof EnvSchema>;

function isProductionCallback(value: string): boolean {
  if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false;

  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/\.$/, '');
    return (
      !/[%*]/.test(hostname) &&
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

const googleOAuthSchema = z.object({
  GOOGLE_CLIENT_ID: z
    .string({ required_error: 'is required when GOOGLE_OAUTH_ENABLED is true' })
    .regex(
      /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i,
      'must be a Google OAuth web client ID',
    ),
  GOOGLE_CLIENT_SECRET: z
    .string({ required_error: 'is required when GOOGLE_OAUTH_ENABLED is true' })
    .refine(
      (secret) =>
        /^[a-z0-9_-]{16,}$/i.test(secret) &&
        !isPlaceholderSecret(secret) &&
        !/^(?:gocspx[_-])?(?:placeholder|example|dummy|fake|your[_-]|replace[_-])/i.test(secret),
      'must be a non-placeholder Google OAuth client secret',
    ),
  GOOGLE_CALLBACK_URL: z
    .string({ required_error: 'is required when GOOGLE_OAUTH_ENABLED is true' })
    .refine(isOAuthCallback, 'must be an absolute HTTP(S) URL without credentials or fragments'),
});

const productionGoogleSchema = googleOAuthSchema.extend({
  GOOGLE_CALLBACK_URL: z
    .string({ required_error: 'is required when GOOGLE_OAUTH_ENABLED is true' })
    .refine(
      isProductionCallback,
      'must be an absolute HTTPS URL without credentials, fragments or a loopback host',
    ),
});

export function parseGoogleEnv(
  input: unknown,
  production: boolean,
): z.infer<typeof googleOAuthSchema> {
  const parsed = (production ? productionGoogleSchema : googleOAuthSchema).safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatEnvIssues(parsed.error)}`);
  }

  return parsed.data;
}

function isOAuthCallback(value: string): boolean {
  if (!/^https?:\/\//i.test(value) || /[\s\\#]/.test(value)) return false;

  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.hostname.includes('*');
  } catch {
    return false;
  }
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
  return parsed.data;
}
