import { EnvSchema, formatEnvIssues, loadEnv } from './env';
import { DEV_JWT_SECRET } from '../modules/auth/auth.constants';

const databaseEnv = { DATABASE_URL: 'postgresql://localhost/quizforge_env_test' };
const productionWebEnv = {
  CORS_ORIGIN: 'https://quizforge.example',
  FRONTEND_URL: 'https://quizforge.example',
};

describe('MEDIA_STORAGE_DIR', () => {
  it('defaults to the local media directory and accepts a configured directory', () => {
    expect(EnvSchema.parse(databaseEnv).MEDIA_STORAGE_DIR).toBe('./storage/media');
    expect(
      EnvSchema.parse({ ...databaseEnv, MEDIA_STORAGE_DIR: './persistent/media' })
        .MEDIA_STORAGE_DIR,
    ).toBe('./persistent/media');
    expect(EnvSchema.safeParse({ ...databaseEnv, MEDIA_STORAGE_DIR: ' ' }).success).toBe(false);
  });

  describe('MEDIA_STORAGE_DRIVER', () => {
    const supabaseEnv = {
      ...databaseEnv,
      ...productionWebEnv,
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(48),
      MEDIA_STORAGE_DRIVER: 'supabase',
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: `sb_secret_${'x'.repeat(24)}`,
      SUPABASE_STORAGE_BUCKET: 'media-assets',
    };

    it('defaults to local without Supabase credentials', () => {
      expect(EnvSchema.parse(databaseEnv).MEDIA_STORAGE_DRIVER).toBe('local');
      expect(
        EnvSchema.parse({ ...supabaseEnv, MEDIA_STORAGE_DRIVER: 'local', SUPABASE_URL: 'invalid' })
          .MEDIA_STORAGE_DRIVER,
      ).toBe('local');
      expect(EnvSchema.safeParse({ ...databaseEnv, MEDIA_STORAGE_DRIVER: 'invalid' }).success).toBe(
        false,
      );
    });

    it('accepts a valid production Supabase configuration', () => {
      expect(EnvSchema.parse(supabaseEnv).MEDIA_STORAGE_DRIVER).toBe('supabase');
    });

    it.each([
      ['SUPABASE_URL', undefined],
      ['SUPABASE_URL', 'http://project.supabase.co'],
      ['SUPABASE_URL', 'https://user:secret@project.supabase.co'],
      ['SUPABASE_URL', 'https://project.supabase.co/path'],
      ['SUPABASE_URL', 'https://project.supabase.co?'],
      ['SUPABASE_URL', 'https://project.supabase.co#'],
      ['SUPABASE_STORAGE_BUCKET', undefined],
      ['SUPABASE_STORAGE_BUCKET', '../private'],
      ['SUPABASE_SERVICE_ROLE_KEY', undefined],
      ['SUPABASE_SERVICE_ROLE_KEY', 'private-invalid-test-secret'],
    ])('rejects invalid %s without exposing its value', (name, value) => {
      const result = EnvSchema.safeParse({ ...supabaseEnv, [name]: value });
      if (result.success) throw new Error('Expected invalid Supabase configuration');
      expect(formatEnvIssues(result.error)).toContain(`${name}:`);
      if (value) expect(formatEnvIssues(result.error)).not.toContain(value);
    });
  });
});

describe('TRUST_PROXY', () => {
  it('defaults to disabled and accepts explicit IP addresses', () => {
    expect(EnvSchema.parse(databaseEnv).TRUST_PROXY).toBe(false);
    expect(EnvSchema.parse({ ...databaseEnv, TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(false);
    expect(EnvSchema.parse({ ...databaseEnv, TRUST_PROXY: '192.0.2.10, ::1' }).TRUST_PROXY).toEqual(
      ['192.0.2.10', '::1'],
    );
  });

  it.each(['true', '1', 'loopback', '192.0.2.0/24', '192.0.2.10,', ''])('rejects %j', (value) => {
    const result = EnvSchema.safeParse({ ...databaseEnv, TRUST_PROXY: value });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatEnvIssues(result.error)).toBe(
        'TRUST_PROXY: must be false or a comma-separated list of trusted proxy IP addresses',
      );
    }
  });
});

describe('loadEnv() startup validation', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const googleEnv = {
    GOOGLE_CLIENT_ID: '123456789012-abc123.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'GOCSPX-aB2cD3eF4gH5iJ6kL7mN',
    GOOGLE_CALLBACK_URL: 'https://api.quizforge.example/api/v1/auth/google/callback',
  };
  const googleKeys = Object.keys(googleEnv) as Array<keyof typeof googleEnv>;
  const flagKeys = ['GOOGLE_OAUTH_ENABLED', 'PASSWORD_RESET_EMAIL_ENABLED'] as const;
  const originalFlags = flagKeys.map((key) => process.env[key]);
  const originalGoogleEnv = googleKeys.map((key) => process.env[key]);
  const webKeys = Object.keys(productionWebEnv) as Array<keyof typeof productionWebEnv>;
  const originalWebEnv = webKeys.map((key) => process.env[key]);

  beforeEach(() => {
    jest.spyOn(process, 'loadEnvFile').mockImplementation(() => undefined);
    googleKeys.forEach((key) => delete process.env[key]);
    flagKeys.forEach((key) => delete process.env[key]);
    Object.assign(process.env, productionWebEnv, databaseEnv);
  });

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
    flagKeys.forEach((key, index) => {
      const value = originalFlags[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    setEnv(originalNodeEnv, originalJwtSecret);
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    googleKeys.forEach((key, index) => {
      const value = originalGoogleEnv[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    webKeys.forEach((key, index) => {
      const value = originalWebEnv[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    jest.restoreAllMocks();
  });

  it('defaults NODE_ENV to development when it is not declared', () => {
    setEnv(undefined, undefined);

    expect(loadEnv().NODE_ENV).toBe('development');
  });

  it.each([undefined, '', '   '])('rejects missing or blank DATABASE_URL (%j)', (value) => {
    setEnv('development', undefined);
    if (value === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = value;

    expect(() => loadEnv()).toThrow(
      `Invalid environment configuration: DATABASE_URL: ${value === undefined ? 'is required' : 'must not be empty'}`,
    );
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
    setEnv('production', DEV_JWT_SECRET);

    expect(() => loadEnv()).toThrow(/JWT_SECRET: must not be a placeholder or development secret/);
  });

  it('accepts valid production JWT and Google OAuth configuration', () => {
    setEnv('production', 'a'.repeat(48));
    Object.assign(process.env, googleEnv);
    process.env.GOOGLE_OAUTH_ENABLED = 'true';

    expect(loadEnv()).toMatchObject({ NODE_ENV: 'production', GOOGLE_OAUTH_ENABLED: true });
  });

  it.each([undefined, 'false'])(
    'starts production without Google credentials with flag %s',
    (flag) => {
      setEnv('production', 'a'.repeat(48));
      if (flag !== undefined) process.env.GOOGLE_OAUTH_ENABLED = flag;
      expect(loadEnv()).toMatchObject({
        GOOGLE_OAUTH_ENABLED: false,
        PASSWORD_RESET_EMAIL_ENABLED: false,
      });
    },
  );

  it.each(flagKeys)('rejects non-boolean %s', (flag) => {
    process.env[flag] = 'yes';
    expect(() => loadEnv()).toThrow(`${flag}: must be true or false`);
  });

  it('fails startup when password recovery email is enabled without a provider', () => {
    process.env.PASSWORD_RESET_EMAIL_ENABLED = 'true';
    expect(() => loadEnv()).toThrow(
      'PASSWORD_RESET_EMAIL_ENABLED: cannot be enabled because no mail provider is configured',
    );
  });

  it.each([
    ['CORS_ORIGIN', undefined],
    ['FRONTEND_URL', undefined],
    ['CORS_ORIGIN', 'https://quizforge.example,https://quizforge.example'],
    ['CORS_ORIGIN', 'https://quizforge.example/'],
    ['CORS_ORIGIN', 'https://user:secret@quizforge.example'],
    ['CORS_ORIGIN', 'https://quizforge.example/path'],
    ['CORS_ORIGIN', 'https://quizforge.example?query=1'],
    ['CORS_ORIGIN', 'https://*.quizforge.example'],
    ['CORS_ORIGIN', 'https://%2a.example'],
    ['FRONTEND_URL', 'https://%2a.example'],
    ['CORS_ORIGIN', 'https://localhost'],
    ['CORS_ORIGIN', 'https://127.0.0.1'],
    ['CORS_ORIGIN', 'https://[::1]'],
    ['CORS_ORIGIN', 'https://quizforge.example,'],
    ['FRONTEND_URL', 'http://quizforge.example'],
    ['FRONTEND_URL', 'https://localhost'],
    ['FRONTEND_URL', 'https://127.0.0.1'],
    ['FRONTEND_URL', 'https://[::1]'],
    ['FRONTEND_URL', 'https://user:secret@quizforge.example'],
    ['FRONTEND_URL', 'https://quizforge.example#fragment'],
  ])('rejects invalid production %s without echoing its value', (key, value) => {
    setEnv('production', 'a'.repeat(48));
    Object.assign(process.env, googleEnv);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;

    expect(() => loadEnv()).toThrow(`Invalid environment configuration: ${key}:`);
    try {
      loadEnv();
    } catch (error) {
      if (value !== undefined) expect((error as Error).message).not.toContain(value);
    }
  });

  it('accepts multiple unique production CORS origins and preserves non-production defaults', () => {
    setEnv('production', 'a'.repeat(48));
    Object.assign(process.env, googleEnv, {
      CORS_ORIGIN: 'https://quizforge.example, https://admin.quizforge.example',
      FRONTEND_URL: 'https://quizforge.example/app',
    });
    expect(loadEnv().CORS_ORIGIN).toBe('https://quizforge.example,https://admin.quizforge.example');

    setEnv('test', undefined);
    delete process.env.CORS_ORIGIN;
    delete process.env.FRONTEND_URL;
    expect(loadEnv()).toMatchObject({
      CORS_ORIGIN: 'http://localhost:5173',
      FRONTEND_URL: 'http://localhost:5173',
    });
  });

  it.each(googleKeys)('rejects production without %s', (key) => {
    setEnv('production', 'a'.repeat(48));
    Object.assign(process.env, googleEnv);
    process.env.GOOGLE_OAUTH_ENABLED = 'true';
    delete process.env[key];

    expect(() => loadEnv()).toThrow(`${key}: is required when GOOGLE_OAUTH_ENABLED is true`);
  });

  it.each([
    ['GOOGLE_CLIENT_ID', '   '],
    ['GOOGLE_CLIENT_ID', 'placeholder_google_client_id'],
    ['GOOGLE_CLIENT_ID', 'abc.apps.googleusercontent.com'],
    ['GOOGLE_CLIENT_SECRET', '   '],
    ['GOOGLE_CLIENT_SECRET', 'GOCSPX-fake_secret_used_as_fixture'],
    ['GOOGLE_CLIENT_SECRET', 'invalid.secret.value'],
    ['GOOGLE_CALLBACK_URL', '/api/v1/auth/google/callback'],
    ['GOOGLE_CALLBACK_URL', 'http://api.quizforge.example/callback'],
    ['GOOGLE_CALLBACK_URL', 'https://localhost./callback'],
    ['GOOGLE_CALLBACK_URL', 'https://127.1/callback'],
    ['GOOGLE_CALLBACK_URL', 'https://[::1]/callback'],
    ['GOOGLE_CALLBACK_URL', 'https://user:sensitive@api.quizforge.example/callback'],
  ])('rejects invalid %s without echoing its value', (key, value) => {
    setEnv('production', 'a'.repeat(48));
    Object.assign(process.env, googleEnv, { GOOGLE_OAUTH_ENABLED: 'true', [key]: value });

    expect(() => loadEnv()).toThrow(`Invalid environment configuration: ${key}:`);
    try {
      loadEnv();
    } catch (error) {
      expect((error as Error).message).not.toContain(value);
    }
  });

  it('rejects an unknown NODE_ENV with only the variable name and reason', () => {
    setEnv('staging', 'a'.repeat(48));

    expect(() => loadEnv()).toThrow(
      'Invalid environment configuration: NODE_ENV: must be development, test or production',
    );
  });
});
