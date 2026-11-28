import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Env } from "../common/env.js";

export interface ChunkRef {
  recordingId: string;
  seq: number;
}

/** What to persist in the RecordingChunk row after put(). Exactly one of the two is set. */
export interface StoredChunk {
  bytes: Buffer | null;
  objectKey: string | null;
}

export interface ChunkRow {
  recordingId: string;
  seq: number;
  bytes: Uint8Array | Buffer | null;
  objectKey: string | null;
}

export interface ChunkStorage {
  readonly kind: "s3" | "db";
  put(ref: ChunkRef, data: Buffer): Promise<StoredChunk>;
  get(row: ChunkRow): Promise<Buffer>;
  delete(row: ChunkRow): Promise<void>;
}

/** Default: the chunk bytes live in the Postgres row itself (bytea). */
export class DbChunkStorage implements ChunkStorage {
  readonly kind = "db" as const;
  async put(_ref: ChunkRef, data: Buffer): Promise<StoredChunk> {
    return { bytes: data, objectKey: null };
  }
  async get(row: ChunkRow): Promise<Buffer> {
    if (!row.bytes) throw new Error("Chunk bytes missing");
    return Buffer.from(row.bytes);
  }
  async delete(): Promise<void> {
    // The row (and its bytes) is removed together with the chunk record.
  }
}

/** The part of S3Client that is used. Tests inject a fake. */
export interface S3Like {
  send(command: unknown): Promise<unknown>;
}

export class S3ChunkStorage implements ChunkStorage {
  readonly kind = "s3" as const;
  constructor(
    private readonly client: S3Like,
    private readonly bucket: string,
  ) {}
  async put(ref: ChunkRef, data: Buffer): Promise<StoredChunk> {
    const objectKey = `recordings/${ref.recordingId}/${String(ref.seq).padStart(8, "0")}.chunk`;
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: objectKey, Body: data }));
    return { bytes: null, objectKey };
  }
  async get(row: ChunkRow): Promise<Buffer> {
    if (!row.objectKey) throw new Error("Chunk object key missing");
    const out = (await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: row.objectKey }))) as { Body?: { transformToByteArray(): Promise<Uint8Array> } };
    if (!out.Body) throw new Error("Empty object body");
    return Buffer.from(await out.Body.transformToByteArray());
  }
  async delete(row: ChunkRow): Promise<void> {
    if (row.objectKey) await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: row.objectKey }));
  }
}

/** S3-compatible storage when all S3_* values are set, otherwise Postgres. */
export function createChunkStorage(env: Env): ChunkStorage {
  if (env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
    const client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    });
    return new S3ChunkStorage(client, env.S3_BUCKET);
  }
  return new DbChunkStorage();
}
