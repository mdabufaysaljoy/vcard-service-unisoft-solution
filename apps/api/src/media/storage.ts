import { mkdir, readFile, writeFile, unlink, access } from 'node:fs/promises';
import { resolve } from 'node:path';
/** Storage keys are generated internally; adapters never accept user paths. */
export interface StorageAdapter {
  ready(): Promise<void>;
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}
export class LocalStorage implements StorageAdapter {
  private root: string;
  constructor(directory: string) {
    this.root = resolve(directory);
  }
  private path(key: string) {
    if (!/^[a-f0-9]{48}(?:-thumb)?\.webp$/.test(key))
      throw new Error('Invalid internal storage key');
    return resolve(this.root, key);
  }
  async ready() {
    try {
      await access(resolve(this.root, '.vcard-restore-incomplete'));
      throw new Error('Restore destination is incomplete.');
    } catch (e) {
      if (!(e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT'))
        throw e;
    }
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await access(this.root, 6);
  }
  async put(key: string, data: Buffer) {
    await writeFile(this.path(key), data, { flag: 'wx', mode: 0o600 });
  }
  get(key: string) {
    return readFile(this.path(key));
  }
  async remove(key: string) {
    await unlink(this.path(key)).catch((e: unknown) => {
      if (!(e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT'))
        throw e;
    });
  }
}
