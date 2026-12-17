import { loadEnv } from './env';
import { DEFAULT_JWT_SECRET } from '../modules/auth/auth.constants';

describe('loadEnv() startup validation', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalJwtSecret = process.env.JWT_SECRET;

  const setEnv = (nodeEnv?: string, jwtSecret?: string): void => {
    if (nodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = nodeEnv;
    }
    if (jwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = jwtSecret;
    }
  };

  afterEach(() => {
    setEnv(originalNodeEnv, originalJwtSecret);
  });

  it('defaults NODE_ENV to development when it is not declared', () => {
    setEnv(undefined, undefined);

    expect(loadEnv().NODE_ENV).toBe('development');
  });

  it('allows development without JWT_SECRET', () => {
    setEnv('development', undefined);

    expect(loadEnv().NODE_ENV).toBe('development');
  });

  it('allows test without JWT_SECRET', () => {
    setEnv('test', undefined);

    expect(loadEnv().NODE_ENV).toBe('test');
  });

  it('rejects production without JWT_SECRET', () => {
    setEnv('production', undefined);

    expect(() => loadEnv()).toThrow(
      'Invalid environment configuration: JWT_SECRET: is required when NODE_ENV is production',
    );
  });

  it('rejects a short production JWT_SECRET without echoing its value', () => {
    const shortSecret = 'short';
    setEnv('production', shortSecret);

    let message = '';
    try {
      loadEnv();
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('JWT_SECRET: must contain at least 32 characters in production');
    expect(message).not.toContain(shortSecret);
  });

  it('rejects a placeholder production JWT_SECRET', () => {
    setEnv('production', 'placeholder-value-placeholder-value-placeholder-value');

    expect(() => loadEnv()).toThrow(/JWT_SECRET: must not be a placeholder or development secret/);
  });

  it('rejects the development JWT_SECRET in production', () => {
    setEnv('production', DEFAULT_JWT_SECRET);

    expect(() => loadEnv()).toThrow(/JWT_SECRET: must not be a placeholder or development secret/);
  });

  it('accepts a sufficiently strong production secret', () => {
    setEnv('production', 'a'.repeat(48));

    expect(loadEnv().NODE_ENV).toBe('production');
  });

  it('rejects an unknown NODE_ENV with only the variable name and reason', () => {
    setEnv('staging', 'a'.repeat(48));

    expect(() => loadEnv()).toThrow(
      'Invalid environment configuration: NODE_ENV: must be development, test or production',
    );
  });
});
