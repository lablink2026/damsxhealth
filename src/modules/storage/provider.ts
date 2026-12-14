export interface StoredObject {
  key: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageProvider {
  name: string;
  putObject(params: { key: string; buffer: Buffer; mimeType: string }): Promise<StoredObject>;
  getObject(key: string): Promise<Buffer | null>;
  deleteObject(key: string): Promise<void>;
}
