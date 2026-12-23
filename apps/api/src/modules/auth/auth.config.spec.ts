import { ConfigService } from '@nestjs/config';
import { createAuthConfig } from './auth.config';
import {
  DEFAULT_JWT_ACCESS_EXPIRES_IN,
  DEFAULT_JWT_REFRESH_EXPIRES_IN,
  DEV_JWT_SECRET,
} from './auth.constants';

describe('createAuthConfig', () => {
  const mockConfig = (values: Record<string, string | undefined>): ConfigService =>
    ({
      get: jest.fn((key: string, defaultValue?: string) => values[key] ?? defaultValue),
    }) as unknown as ConfigService;

  const strongSecret = 'a'.repeat(48);

  it('uses the development secret when none is configured outside production', () => {
    expect(createAuthConfig(mockConfig({ NODE_ENV: 'development' })).jwtSecret).toBe(
      DEV_JWT_SECRET,
    );
    expect(createAuthConfig(mockConfig({ NODE_ENV: 'test' })).jwtSecret).toBe(DEV_JWT_SECRET);
    expect(createAuthConfig(mockConfig({})).jwtSecret).toBe(DEV_JWT_SECRET);
  });

  it('uses a configured secret outside production', () => {
    const config = createAuthConfig(
      mockConfig({ NODE_ENV: 'development', JWT_SECRET: 'local-secret' }),
    );
    expect(config.jwtSecret).toBe('local-secret');
  });

  it('rejects production without JWT_SECRET', () => {
    expect(() => createAuthConfig(mockConfig({ NODE_ENV: 'production' }))).toThrow(
      /JWT_SECRET: is required when NODE_ENV is production/,
    );
  });

  it('rejects a short production secret', () => {
    expect(() =>
      createAuthConfig(mockConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })),
    ).toThrow(/JWT_SECRET: must contain at least 32 characters in production/);
  });

  it('rejects the development secret in production', () => {
    expect(() =>
      createAuthConfig(mockConfig({ NODE_ENV: 'production', JWT_SECRET: DEV_JWT_SECRET })),
    ).toThrow(/JWT_SECRET: must not be a placeholder or development secret in production/);
  });

  it('uses a valid configured secret in production', () => {
    const config = createAuthConfig(
      mockConfig({ NODE_ENV: 'production', JWT_SECRET: strongSecret }),
    );
    expect(config.jwtSecret).toBe(strongSecret);
    expect(config.jwtSecret).not.toBe(DEV_JWT_SECRET);
  });

  it('never includes the secret value in error messages', () => {
    const short = 'very-short';
    let message = '';
    try {
      createAuthConfig(mockConfig({ NODE_ENV: 'production', JWT_SECRET: short }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('JWT_SECRET');
    expect(message).not.toContain(short);
  });

  it('applies expiry defaults and overrides', () => {
    const defaults = createAuthConfig(mockConfig({}));
    expect(defaults.accessExpiresIn).toBe(DEFAULT_JWT_ACCESS_EXPIRES_IN);
    expect(defaults.refreshExpiresIn).toBe(DEFAULT_JWT_REFRESH_EXPIRES_IN);

    const overrides = createAuthConfig(
      mockConfig({ JWT_ACCESS_EXPIRES_IN: '30m', JWT_REFRESH_EXPIRES_IN: '14d' }),
    );
    expect(overrides.accessExpiresIn).toBe('30m');
    expect(overrides.refreshExpiresIn).toBe('14d');
  });
});
