import fs from 'fs/promises';
import path from 'path';
import { StorageProvider, StoredObject } from './provider';

/**
 * Private filesystem storage outside public/ so patient reports and lab KYC documents
 * can only be accessed via authorized API routes.
 */
export class LocalVaultStorageProvider implements StorageProvider {
  name = 'local-vault';
  private baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir =
      baseDir ||
      (process.env.VERCEL
        ? path.resolve('/tmp', 'lablinks-storage-vault')
        : path.resolve(process.cwd(), '.storage-vault'));
  }

  private resolveSafePath(key: string): string {
    const cleaned = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const target = path.resolve(this.baseDir, cleaned);
    if (!target.startsWith(this.baseDir)) {
      throw new Error('Invalid storage object key');
    }
    return target;
  }

  async putObject(params: { key: string; buffer: Buffer; mimeType: string }): Promise<StoredObject> {
    const fullPath = this.resolveSafePath(params.key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.buffer);
    return {
      key: params.key,
      sizeBytes: params.buffer.byteLength,
      mimeType: params.mimeType
    };
  }

  async getObject(key: string): Promise<Buffer | null> {
    const fullPath = this.resolveSafePath(key);
    try {
      return await fs.readFile(fullPath);
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await fs.rm(fullPath, { force: true });
  }
}
