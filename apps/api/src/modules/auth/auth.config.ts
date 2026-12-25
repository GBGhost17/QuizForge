import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtEnvSchema, formatEnvIssues } from '../../config/env';
import {
  DEFAULT_JWT_ACCESS_EXPIRES_IN,
  DEFAULT_JWT_REFRESH_EXPIRES_IN,
  DEV_JWT_SECRET,
} from './auth.constants';

/** Single source of truth for JWT signing/verification settings. */
export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

export interface AuthConfig {
  jwtSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

/**
 * Resolves the JWT secret once. The development secret is used only outside production;
 * production values go through the same validation used at process startup.
 */
export function createAuthConfig(configService: ConfigService): AuthConfig {
  const nodeEnv = configService.get<string>('NODE_ENV');
  const isProduction = nodeEnv === 'production';
  const configuredSecret = configService.get<string>('JWT_SECRET');
  const candidateSecret = configuredSecret ?? (isProduction ? undefined : DEV_JWT_SECRET);

  const parsed = JwtEnvSchema.safeParse({ NODE_ENV: nodeEnv, JWT_SECRET: candidateSecret });
  if (!parsed.success) {
    throw new Error(`Invalid JWT configuration: ${formatEnvIssues(parsed.error)}`);
  }

  const jwtSecret = parsed.data.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error(
      'Invalid JWT configuration: JWT_SECRET: is required when NODE_ENV is production',
    );
  }

  return {
    jwtSecret,
    accessExpiresIn: configService.get<string>(
      'JWT_ACCESS_EXPIRES_IN',
      DEFAULT_JWT_ACCESS_EXPIRES_IN,
    ),
    refreshExpiresIn: configService.get<string>(
      'JWT_REFRESH_EXPIRES_IN',
      DEFAULT_JWT_REFRESH_EXPIRES_IN,
    ),
  };
}

@Module({
  imports: [ConfigModule],
  providers: [{ provide: AUTH_CONFIG, inject: [ConfigService], useFactory: createAuthConfig }],
  exports: [AUTH_CONFIG],
})
export class AuthConfigModule {}
