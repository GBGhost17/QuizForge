import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { GoogleStrategy } from '../src/modules/auth/strategies/google.strategy';

describe('Auth Integration Tests (Stage S03)', () => {
  let prisma: PrismaService;
  let authService: AuthService;
  let moduleRef: TestingModule;
  let app: INestApplication;

  const testEmail = 'integration.student@quizforge.local';
  const testPassword = 'StrongPassword123';
  let createdUserId: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuthModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService({ GOOGLE_OAUTH_ENABLED: 'false' }))
      .compile();

    prisma = moduleRef.get<PrismaService>(PrismaService);
    authService = moduleRef.get<AuthService>(AuthService);
    app = moduleRef.createNestApplication();
    await app.init();

    // Clean up if previous run left test user
    await prisma.user.deleteMany({ where: { email: testEmail } });
  });

  afterAll(async () => {
    if (createdUserId) {
      await prisma.user.deleteMany({ where: { id: createdUserId } });
    }
    await app.close();
  });

  it('registers a new user and issues access/refresh tokens', async () => {
    const response = await authService.register({
      email: testEmail,
      password: testPassword,
      name: 'Integration Test User',
    });

    expect(response.accessToken).toBeDefined();
    expect(response.refreshToken).toBeDefined();
    expect(response.user.email).toBe(testEmail);
    expect(response.user.role).toBe('USER');

    createdUserId = response.user.id;

    // Verify stored password is an Argon2id hash, not plain text
    const stored = await prisma.user.findUnique({ where: { id: createdUserId } });
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.passwordHash).not.toBe(testPassword);
  });

  it('authenticates the registered user via login', async () => {
    const loginRes = await authService.login({
      email: testEmail,
      password: testPassword,
    });

    expect(loginRes.accessToken).toBeDefined();
    expect(loginRes.refreshToken).toBeDefined();
    expect(loginRes.user.id).toBe(createdUserId);
  });

  it('rotates refresh token and invalidates old one', async () => {
    const initialLogin = await authService.login({
      email: testEmail,
      password: testPassword,
    });

    const oldRefreshToken = initialLogin.refreshToken;

    // Refresh token
    const refreshRes = await authService.refresh({ refreshToken: oldRefreshToken });
    expect(refreshRes.accessToken).toBeDefined();
    expect(refreshRes.refreshToken).toBeDefined();
    expect(refreshRes.refreshToken).not.toBe(oldRefreshToken);

    // Replay attack / reuse detection: using oldRefreshToken must now fail
    await expect(authService.refresh({ refreshToken: oldRefreshToken })).rejects.toThrow(
      'Refresh token đã bị thu hồi hoặc đã được sử dụng',
    );
  });

  it('revokes refresh tokens upon logout', async () => {
    const loginRes = await authService.login({
      email: testEmail,
      password: testPassword,
    });

    await authService.logout(createdUserId, loginRes.refreshToken);

    // Using the logged out token must fail
    await expect(authService.refresh({ refreshToken: loginRes.refreshToken })).rejects.toThrow();
  });

  it('serves disabled auth endpoints without registering Google or issuing tokens', async () => {
    expect(moduleRef.get(GoogleStrategy)).toBeNull();
    const server = app.getHttpServer();
    for (const path of ['/auth/google', '/auth/google/callback?code=fixture']) {
      const response = await request(server).get(path).expect(503);
      expect(response.body.message).toBe('Đăng nhập bằng Google chưa được bật.');
      expect(response.headers).not.toHaveProperty('location');
      expect(response.headers).not.toHaveProperty('set-cookie');
    }
    const where = { userId: createdUserId };
    const count = await prisma.passwordResetToken.count({ where });
    const response = await request(server)
      .post('/auth/forgot-password')
      .send({ email: testEmail })
      .expect(503);
    expect(response.body.message).toBe('Khôi phục mật khẩu tự động qua email chưa được bật.');
    expect(response.body).not.toHaveProperty('resetToken');
    expect(await prisma.passwordResetToken.count({ where })).toBe(count);
  });

  it('resets a password using an existing valid token', async () => {
    const rawResetToken = 'test-integration-reset-token-xyz';
    const tokenHash = authService.hashToken(rawResetToken);
    await prisma.passwordResetToken.create({
      data: {
        userId: createdUserId,
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const newPassword = 'BrandNewPassword456';
    const resetRes = await authService.resetPassword({
      token: rawResetToken,
      newPassword,
    });
    expect(resetRes.message).toContain('thành công');

    // Login with old password must fail
    await expect(authService.login({ email: testEmail, password: testPassword })).rejects.toThrow();

    // Login with new password must succeed
    const newLogin = await authService.login({ email: testEmail, password: newPassword });
    expect(newLogin.accessToken).toBeDefined();
  });

  it('allows only one concurrent reset with the same token', async () => {
    const token = 'test-integration-concurrent-reset-token';
    const tokenHash = authService.hashToken(token);
    await prisma.passwordResetToken.create({
      data: { userId: createdUserId, tokenHash, expiresAt: new Date(Date.now() + 60_000) },
    });

    const passwords = ['FirstNewPassword123', 'SecondNewPassword456'];
    const results = await Promise.allSettled(
      passwords.map((newPassword) => authService.resetPassword({ token, newPassword })),
    );
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'fulfilled' }),
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({
            message: 'Mã khôi phục mật khẩu không hợp lệ hoặc đã hết hạn',
          }),
        }),
      ]),
    );
    const winner = passwords[results.findIndex((result) => result.status === 'fulfilled')];
    if (!winner) throw new Error('No reset succeeded');
    await expect(authService.login({ email: testEmail, password: winner })).resolves.toMatchObject({
      user: { id: createdUserId },
    });
  });
});
