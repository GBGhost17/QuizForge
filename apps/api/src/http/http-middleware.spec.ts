import { ExpressAdapter } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import request from 'supertest';
import { createRateLimiter } from './rate-limit';
import { requestContext } from './request-context';

const authPath = '/api/v1/auth/login';
const generalPath = '/api/v1/tests';
const userId = 'd9428888-122b-4a11-9aa2-7bfeb029343b';
const mediaPath = '/api/v1/media';
const mediaAssetPath = `${mediaPath}/${userId}`;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

describe('request context', () => {
  const adapter = new ExpressAdapter();
  adapter.use(requestContext);
  adapter.post('/api/v1/results/:id', (req: Request, res: Response) => {
    req.user = { id: req.params.id, email: 'private@example.test' };
    res.setHeader('Set-Cookie', 'refreshToken=private-response-cookie');
    res.json({ requestId: req.requestId, answer: 'private-response-answer' });
  });

  afterEach(() => jest.restoreAllMocks());

  it('echoes a valid ID and writes exactly one allowlisted JSON line on finish', async () => {
    const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const response = await request(adapter.getInstance())
      .post(`/api/v1/results/${userId}?code=private-code&accessToken=private-token`)
      .set('X-Request-Id', 'request.ID_123-456')
      .set('Authorization', 'Bearer private-bearer')
      .set('Cookie', 'refreshToken=private-request-cookie')
      .send({ password: 'private-password', answer: 'private-request-answer' })
      .expect(200)
      .expect('X-Request-Id', 'request.ID_123-456');

    expect(response.body.requestId).toBe('request.ID_123-456');
    expect(output).toHaveBeenCalledTimes(1);
    const line = String(output.mock.calls[0]?.[0]);
    expect(line.split('\n')).toHaveLength(2);
    expect(JSON.parse(line)).toEqual({
      event: 'http.access',
      timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      requestId: 'request.ID_123-456',
      method: 'POST',
      path: '/api/v1/results/:id',
      statusCode: 200,
      durationMs: expect.any(Number),
      userId,
    });
  });

  it.each([undefined, 'short', 'invalid,id', 'a'.repeat(129)])(
    'generates and echoes a UUID for request ID %p without logging a non-UUID user',
    async (id) => {
      const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const call = request(adapter.getInstance()).post('/api/v1/results/private-path-token');
      if (id !== undefined) call.set('X-Request-Id', id);
      const response = await call.expect(200).expect('X-Request-Id', uuidPattern);
      expect(response.body.requestId).toBe(response.headers['x-request-id']);
      const line = String(output.mock.calls[0]?.[0]);
      expect(line).not.toContain('private-path-token');
      expect(JSON.parse(line)).not.toHaveProperty('userId');
    },
  );
});

describe('rate limiting', () => {
  function setup(now: () => number, trustProxy: false | string[] = false, capacity?: number) {
    const adapter = new ExpressAdapter();
    adapter.set('trust proxy', trustProxy);
    adapter.use(createRateLimiter(now, capacity));
    adapter.use((_req: Request, res: Response) => res.sendStatus(200));
    return request(adapter.getInstance());
  }

  it('uses separate limits, ignores untrusted forwarded IPs, and resets at expiry', async () => {
    let now = 0;
    const api = setup(() => now);
    for (let i = 0; i < 120; i++) {
      if (i < 20) {
        await api
          .get(authPath)
          .set('X-Forwarded-For', `192.0.2.${i + 1}`)
          .expect(200);
      }
      await api.get(generalPath).expect(200);
    }

    now = 59_001;
    await api
      .get('/API/v1/auth/refresh/?ignored=1')
      .set('X-Forwarded-For', '192.0.2.200')
      .expect(429)
      .expect('Retry-After', '1')
      .expect({ statusCode: 429, message: 'Too Many Requests' });
    await api.get(generalPath).expect(429).expect('Retry-After', '1');
    await api.get('/api/v1/health').expect(200);
    await api.get('/api/v1/health/ready').expect(200);
    await api.get('/api/docs').expect(200);

    now = 60_000;
    await api.get(authPath).expect(200);
    await api.get(generalPath).expect(200);
  });

  it('evicts the oldest key at capacity without resetting another client', async () => {
    const api = setup(() => 0, ['127.0.0.1', '::1'], 2);
    const login = (ip: string) => api.get(authPath).set('X-Forwarded-For', ip);
    const [first, second, third] = ['192.0.2.1', '192.0.2.2', '192.0.2.3'] as const;
    for (let i = 0; i < 20; i++) {
      await login(first).expect(200);
      await login(second).expect(200);
    }
    await login(first).expect(429).expect('Retry-After', '60');
    await login(third).expect(200);
    await login(second).expect(429);
    await login(first).expect(200);
  });

  it('isolates media GET/HEAD and upload limits from auth and general traffic', async () => {
    const api = setup(() => 0);
    for (let i = 0; i < 600; i++) {
      if (i < 20) await api.get(authPath).expect(200);
      if (i < 30) await api.post(`${mediaPath}/?foo=bar`).expect(200);
      if (i < 120) await api.get(generalPath).expect(200);
      await api.get(mediaAssetPath).expect(200);
    }
    await api.get(mediaAssetPath).expect(429);
    await api.head(mediaAssetPath).expect(429);
    await api.post(mediaPath).expect(429);
    await api.get(`${mediaPath}/answer-attachments/${userId}`).expect(429);
    await api.post(`${mediaPath}/answer-attachments`).expect(429);
    await api.get(authPath).expect(429);
    await api.get(generalPath).expect(429);
  });

  it.each([
    ['get', mediaAssetPath, 600],
    ['post', mediaPath, 30],
  ] as const)('evicts the oldest media %s client at capacity', async (method, path, limit) => {
    const api = setup(() => 0, ['127.0.0.1', '::1'], 2);
    const hit = (ip: string) => api[method](path).set('X-Forwarded-For', ip);
    const [first, second, third] = ['192.0.2.1', '192.0.2.2', '192.0.2.3'] as const;
    for (let i = 0; i < limit; i++) {
      await hit(first).expect(200);
      await hit(second).expect(200);
    }
    await hit(first).expect(429);
    await hit(third).expect(200);
    await hit(second).expect(429);
    await hit(first).expect(200);
  });
});
