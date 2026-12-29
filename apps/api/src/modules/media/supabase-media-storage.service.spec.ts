import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { SupabaseMediaStorageService } from './supabase-media-storage.service';

describe('SupabaseMediaStorageService', () => {
  const key = `${randomUUID()}.png`;
  const bytes = Buffer.from('image bytes');
  const secret = `sb_secret_${'x'.repeat(24)}`;
  const image = (data = bytes, type = 'image/png') =>
    new Response(new Uint8Array(data), {
      headers: { 'Content-Type': type },
    });
  const endpoint = 'https://project.supabase.co/storage/v1/object';
  let fetchMock: jest.SpyInstance<ReturnType<typeof fetch>, Parameters<typeof fetch>>;
  let storage: SupabaseMediaStorageService;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected fetch'));
    storage = new SupabaseMediaStorageService(
      new ConfigService({
        SUPABASE_URL: 'https://project.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: secret,
        SUPABASE_STORAGE_BUCKET: 'media-assets',
      }),
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it('uploads raw bytes without upserting or following redirects', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await storage.put(key, bytes, 'image/png');
    expect(fetchMock).toHaveBeenCalledWith(
      `${endpoint}/media-assets/${key}`,
      expect.objectContaining({ method: 'POST', redirect: 'error', body: new Uint8Array(bytes) }),
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('content-type')).toBe('image/png');
    expect(headers.get('x-upsert')).toBe('false');
    expect(headers.get('apikey')).toBe(secret);
    expect(headers.has('authorization')).toBe(false);
  });

  it.each([400, 409])('accepts an identical duplicate reported as HTTP %i', async (status) => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ statusCode: '409' }, { status }))
      .mockResolvedValueOnce(image());
    await expect(storage.put(key, bytes, 'image/png')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('normalizes MIME type parameters and casing when accepting identical duplicates', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(image(bytes, 'IMAGE/PNG; charset=utf-8'));
    await expect(storage.put(key, bytes, 'image/png')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['different bytes', 'different MIME'])(
    'rejects a conflict with %s without overwriting',
    async (variation) => {
      fetchMock
        .mockResolvedValueOnce(new Response(null, { status: 409 }))
        .mockResolvedValueOnce(
          variation === 'different bytes'
            ? image(Buffer.from('other'))
            : image(bytes, 'image/jpeg'),
        );
      await expect(storage.put(key, bytes, 'image/png')).rejects.toThrow(
        'existing object does not match',
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('buffers private downloads and handles missing objects for get, exists and remove', async () => {
    fetchMock
      .mockResolvedValueOnce(image())
      .mockResolvedValueOnce(Response.json({ statusCode: '404' }, { status: 400 }))
      .mockResolvedValue(new Response(null, { status: 404 }));
    await expect(storage.get(key)).resolves.toEqual(bytes);
    await expect(storage.get(key)).resolves.toBeNull();
    await expect(storage.exists(key)).resolves.toBe(false);
    await expect(storage.remove(key)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      `${endpoint}/authenticated/media-assets/${key}`,
      expect.objectContaining({ method: 'HEAD' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      `${endpoint}/media-assets/${key}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('rejects oversized storage downloads', async () => {
    fetchMock.mockResolvedValue(image(Buffer.alloc(5 * 1024 * 1024 + 1)));
    await expect(storage.get(key)).rejects.toThrow(
      'Supabase media response could not be read within the size limit',
    );
  });

  it('cancels existence response bodies on success and non-404 errors', async () => {
    const cancel = jest.fn();
    const response = (status: number) => new Response(new ReadableStream({ cancel }), { status });
    fetchMock.mockResolvedValueOnce(response(200)).mockResolvedValueOnce(response(500));

    await expect(storage.exists(key)).resolves.toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    await expect(storage.exists(key)).rejects.toThrow(
      'Supabase media existence check failed (HTTP 500)',
    );
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('redacts provider errors and network exceptions', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(secret, { status: 500 }))
      .mockRejectedValueOnce(new Error(secret));
    await expect(storage.get(key)).rejects.toThrow(/^Supabase media download failed \(HTTP 500\)$/);
    await expect(storage.get(key)).rejects.toThrow(/^Supabase media request failed$/);
  });

  it('does not accept traversal or non-UUID keys', async () => {
    await expect(storage.exists('../secret.png')).rejects.toThrow('Invalid media storage key');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
