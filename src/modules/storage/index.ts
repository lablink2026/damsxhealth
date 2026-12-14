import { StorageProvider } from './provider';
import { LocalVaultStorageProvider } from './local-provider';

export function getStorageProvider(): StorageProvider {
  const mode = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
  if (mode === 's3') {
    if (!process.env.S3_BUCKET || !process.env.S3_ACCESS_KEY || !process.env.S3_SECRET_KEY) {
      throw new Error('STORAGE_PROVIDER=s3 requires S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY.');
    }
    throw new Error('S3/R2 SDK adapter is pending installation of @aws-sdk/client-s3 in deployment setup.');
  }
  return new LocalVaultStorageProvider();
}

export * from './provider';
export * from './local-provider';
