import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { LocalDiskMediaStorageService } from './local-disk-media-storage.service';

describe('LocalDiskMediaStorageService', () => {
  let directory: string;
  let storage: LocalDiskMediaStorageService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'quizforge-media-unit-'));
    storage = new LocalDiskMediaStorageService(new ConfigService({ MEDIA_STORAGE_DIR: directory }));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('publishes bytes atomically, preserves existing objects, and removes failed-write temp files', async () => {
    const key = `${randomUUID()}.png`;
    const data = Buffer.from('89504e470d0a1a0a', 'hex');
    expect(await storage.get(key)).toBeNull();
    await storage.put(key, data, 'image/png');
    await expect(storage.put(key, Buffer.alloc(0), 'image/png')).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(await storage.exists(key)).toBe(true);
    expect(await storage.get(key)).toEqual(data);
    expect(await readdir(directory)).toEqual([key]);
    await storage.remove(key);
    expect(await storage.exists(key)).toBe(false);
  });

  it.each(['../', '..\\', 'C:\\', '/'])('rejects out-of-root key prefix %p', async (prefix) => {
    const key = `${prefix}${randomUUID()}.png`;
    await expect(storage.put(key, Buffer.alloc(0), 'image/png')).rejects.toThrow('Invalid media');
    await expect(storage.get(key)).rejects.toThrow('Invalid media');
    expect(await readdir(directory)).toEqual([]);
  });
});
