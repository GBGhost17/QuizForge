import { ConfigService } from '@nestjs/config';
import type { MediaMimeType } from '@quizforge/shared-types';
import { parseSupabaseStorageEnv } from '../../config/env';
import { MAX_MEDIA_BYTES, mediaExtensions, MEDIA_UUID_V4 } from './media-validation';
import type { MediaStorage } from './media-storage.interface';

export class SupabaseMediaStorageService implements MediaStorage {
  private readonly baseUrl: string;
  private readonly bucket: string;
  private readonly serviceKey: string;

  constructor(config: ConfigService) {
    const env = parseSupabaseStorageEnv(
      {
        SUPABASE_URL: config.get('SUPABASE_URL'),
        SUPABASE_STORAGE_BUCKET: config.get('SUPABASE_STORAGE_BUCKET'),
        SUPABASE_SERVICE_ROLE_KEY: config.get('SUPABASE_SERVICE_ROLE_KEY'),
      },
      config.get('NODE_ENV') === 'production',
    );
    this.baseUrl = `${new URL(env.SUPABASE_URL).origin}/storage/v1/object`;
    this.bucket = env.SUPABASE_STORAGE_BUCKET;
    this.serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  }

  async put(key: string, buffer: Buffer, mimeType: MediaMimeType): Promise<void> {
    const url = this.urlFor(key);
    if (!key.endsWith(`.${mediaExtensions[mimeType]}`)) {
      throw new Error('Media key does not match the validated MIME type');
    }

    const response = await this.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': mimeType,
        'Cache-Control': 'max-age=0, no-store',
        'x-upsert': 'false',
      },
      body: new Uint8Array(buffer),
    });

    const legacyCode = response.status === 400 ? await this.legacyStatus(response) : undefined;
    if (response.status !== 400) await this.discard(response);
    if (response.ok) return;
    if (response.status === 409 || legacyCode === '409') {
      const existing = await this.download(key);
      if (
        existing?.mimeType?.split(';')[0]?.trim().toLowerCase() === mimeType &&
        existing.buffer.equals(buffer)
      )
        return;
      throw new Error('Supabase media conflict: existing object does not match');
    }
    throw new Error(`Supabase media upload failed (HTTP ${response.status})`);
  }

  async get(key: string): Promise<Buffer | null> {
    return (await this.download(key))?.buffer ?? null;
  }

  async exists(key: string): Promise<boolean> {
    const response = await this.request(this.urlFor(key, true), { method: 'HEAD' });
    if (response.status === 404) return false;
    await this.discard(response);
    if (!response.ok)
      throw new Error(`Supabase media existence check failed (HTTP ${response.status})`);
    return true;
  }

  async remove(key: string): Promise<void> {
    const response = await this.request(this.urlFor(key), { method: 'DELETE' });
    const legacyCode = response.status === 400 ? await this.legacyStatus(response) : undefined;
    if (response.status !== 400) await this.discard(response);
    if (!response.ok && response.status !== 404 && legacyCode !== '404') {
      throw new Error(`Supabase media deletion failed (HTTP ${response.status})`);
    }
  }

  private urlFor(key: string, authenticated = false): string {
    const [uuid, extension, ...rest] = key.split('.');
    if (
      !MEDIA_UUID_V4.test(uuid ?? '') ||
      !Object.values(mediaExtensions).includes(extension ?? '') ||
      rest.length
    ) {
      throw new Error('Invalid media storage key');
    }
    return `${this.baseUrl}${authenticated ? '/authenticated' : ''}/${this.bucket}/${key}`;
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('apikey', this.serviceKey);
    if (!this.serviceKey.startsWith('sb_secret_'))
      headers.set('Authorization', `Bearer ${this.serviceKey}`);
    try {
      return await fetch(url, {
        ...init,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error('Supabase media request failed');
    }
  }

  private async download(key: string) {
    const response = await this.request(this.urlFor(key, true));
    const legacyCode = response.status === 400 ? await this.legacyStatus(response) : undefined;
    if (!response.ok) {
      if (response.status !== 400) await this.discard(response);
      if (response.status === 404 || legacyCode === '404') return null;
      throw new Error(`Supabase media download failed (HTTP ${response.status})`);
    }
    return {
      buffer: await this.readBounded(response, MAX_MEDIA_BYTES),
      mimeType: response.headers.get('content-type'),
    };
  }

  private async legacyStatus(response: Response): Promise<string | undefined> {
    // Older Storage REST gateways use HTTP 400 with the real status in JSON.
    try {
      const payload: unknown = JSON.parse((await this.readBounded(response, 4096)).toString());
      if (typeof payload === 'object' && payload !== null && 'statusCode' in payload) {
        if (payload.statusCode === '409' || payload.statusCode === 409) return '409';
        if (payload.statusCode === '404' || payload.statusCode === 404) return '404';
      }
    } catch {
      throw new Error('Supabase media request returned an invalid error response (HTTP 400)');
    }
  }

  private async discard(response: Response): Promise<void> {
    try {
      await response.body?.cancel();
    } catch {
      throw new Error('Supabase media response could not be closed');
    }
  }

  private async readBounded(response: Response, maxBytes: number): Promise<Buffer> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Supabase media response did not contain a body');
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, length);
        length += value.byteLength;
        if (length > maxBytes) {
          await reader.cancel();
          throw new Error('Response exceeds limit');
        }
        chunks.push(value);
      }
    } catch {
      throw new Error('Supabase media response could not be read within the size limit');
    } finally {
      reader.releaseLock();
    }
  }
}
