// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../functions/api/[[path]]';

const frontend = 'https://quizforge.pages.dev';
const API_ORIGIN = 'https://quizforge-api.onrender.com';

describe('Pages API proxy', () => {
  const upstream = vi.fn<typeof fetch>();
  const send = (request: Request) => onRequest({ request, env: { API_ORIGIN } });

  beforeEach(() => {
    upstream.mockReset();
    vi.stubGlobal('fetch', upstream);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('streams a 5 MiB multipart upload with its original boundary and only safe headers', async () => {
    const form = new FormData();
    const bytes = new Uint8Array(5 * 1024 * 1024).fill(42);
    form.set('file', new Blob([bytes], { type: 'image/png' }), 'fixture.png');
    const request = new Request(`${frontend}/api/v1/media?draft=1&value=%23`, {
      method: 'POST',
      body: form,
      headers: {
        authorization: 'Bearer fixture',
        cookie: 'refreshToken=fixture',
        host: 'wrong.example',
        connection: 'X-Request-Id',
        'x-request-id': 'hop-by-hop',
        'content-length': '123',
        'transfer-encoding': 'chunked',
      },
    });
    upstream.mockImplementation(async (url, init) => {
      expect(String(url)).toBe(`${API_ORIGIN}/api/v1/media?draft=1&value=%23`);
      expect(init).toMatchObject({
        method: 'POST',
        redirect: 'manual',
        cf: { cacheTtl: 0, cacheEverything: false },
      });
      expect(init).not.toHaveProperty('cache');
      expect(init?.body).toBe(request.body);
      const forwarded = new Request(url, init);
      expect(forwarded.headers.get('content-type')).toBe(request.headers.get('content-type'));
      expect(forwarded.headers.get('cookie')).toBe('refreshToken=fixture');
      expect(forwarded.headers.get('authorization')).toBe('Bearer fixture');
      for (const name of [
        'host',
        'content-length',
        'transfer-encoding',
        'connection',
        'x-request-id',
      ]) {
        expect(forwarded.headers.has(name)).toBe(false);
      }
      const file = (await forwarded.formData()).get('file');
      expect(file).toBeInstanceOf(File);
      if (!(file instanceof File)) throw new Error('Missing forwarded file');
      expect(file.size).toBe(bytes.length);
      expect(new Uint8Array(await file.arrayBuffer()).every((byte) => byte === 42)).toBe(true);
      return Response.json({ id: 'media-id' }, { status: 201 });
    });
    const response = await send(request);
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: 'media-id' });
  });

  it.each(['GET', 'HEAD'])(
    'forwards %s without a body and preserves cache and cookie headers',
    async (method) => {
      const headers = new Headers({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      const cookies = [
        'first=1; Path=/; HttpOnly',
        'second=2; Expires=Wed, 21 Oct 2037 07:28:00 GMT',
      ];
      for (const cookie of cookies) headers.append('Set-Cookie', cookie);
      upstream.mockResolvedValue(new Response(null, { status: 200, headers }));
      const response = await send(
        new Request(`${frontend}/api/v1/media/answer-attachments/id`, {
          method,
          headers: { 'If-None-Match': '"fixture"' },
        }),
      );
      const init = upstream.mock.calls[0]?.[1];
      expect(init?.method).toBe(method);
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get('if-none-match')).toBe('"fixture"');
      expect(response.headers.getSetCookie()).toEqual(cookies);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    },
  );

  it.each([
    undefined,
    'http://api.example',
    'https://api.example/path',
    'https://secret@api.example',
    'https://api.example?',
    frontend,
  ])('fails closed for missing or invalid API_ORIGIN (%s)', async (origin) => {
    const response = await onRequest({
      request: new Request(`${frontend}/api/v1/health`),
      env: { API_ORIGIN: origin },
    });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      message: 'API proxy chưa được cấu hình hợp lệ.',
    });
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    '/api/../outside',
    '/api//other.example/path',
    '/api/%2f%2fother.example',
    '/api/%252e%252e/outside',
    '/api/%5cother.example',
  ])('rejects ambiguous or out-of-scope paths (%s)', async (path) => {
    expect((await send(new Request(`${frontend}${path}`))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    [`${API_ORIGIN}//other.example/path?ok=true`, `${frontend}//other.example/path?ok=true`],
    ['/login', `${frontend}/login`],
    ['https://accounts.example/oauth', 'https://accounts.example/oauth'],
  ])('rewrites only a backend redirect without following it (%s)', async (location, expected) => {
    upstream.mockResolvedValue(
      new Response(null, { status: 302, headers: { Location: location } }),
    );
    const response = await send(new Request(`${frontend}/api/v1/auth/google`));
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(expected);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('does not expose upstream network errors', async () => {
    upstream.mockRejectedValue(new Error('sensitive upstream detail'));
    const response = await send(new Request(`${frontend}/api/v1/health`));
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      message: 'Không thể kết nối tới máy chủ API.',
    });
  });
});
