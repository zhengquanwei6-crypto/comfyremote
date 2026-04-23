import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';

import type { AppEnv } from '../config/env.schema';

export interface PresignedPutResult {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresInSec: number;
}

export interface HeadObjectResult {
  exists: boolean;
  contentLength: number | null;
  etag: string | null;
  contentType: string | null;
}

export interface GetObjectStreamResult {
  body: Readable;
  contentLength: number | null;
  etag: string | null;
  contentType: string | null;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private internalClient!: S3Client;
  private publicClient!: S3Client;
  private bucket!: string;
  private presignExpiresSec!: number;
  private publicEndpoint!: string;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  onModuleInit(): void {
    const endpoint = this.config.get('S3_ENDPOINT', { infer: true });
    const publicEndpoint = this.config.get('S3_PUBLIC_ENDPOINT', { infer: true }) ?? endpoint;
    const region = this.config.get('S3_REGION', { infer: true });
    const accessKeyId = this.config.get('S3_ACCESS_KEY', { infer: true });
    const secretAccessKey = this.config.get('S3_SECRET_KEY', { infer: true });
    const forcePathStyle = this.config.get('S3_FORCE_PATH_STYLE', { infer: true });

    this.bucket = this.config.get('S3_BUCKET', { infer: true });
    this.presignExpiresSec = this.config.get('S3_PRESIGN_EXPIRES_SEC', { infer: true });
    this.publicEndpoint = publicEndpoint;

    this.internalClient = new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle,
    });
    this.publicClient = new S3Client({
      endpoint: publicEndpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle,
    });

    this.logger.log(
      `S3 configured endpoint=${endpoint} publicEndpoint=${publicEndpoint} bucket=${this.bucket}`,
    );
  }

  getBucket(): string {
    return this.bucket;
  }

  /**
   * Generate a presigned PUT URL that the browser can upload to directly.
   * Uses the public endpoint so the browser can reach MinIO even from outside
   * the docker network.
   */
  async presignPut(params: {
    key: string;
    contentType: string;
    contentLength?: number;
  }): Promise<PresignedPutResult> {
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
      ContentLength: params.contentLength,
    });
    const url = await getSignedUrl(this.publicClient, cmd, {
      expiresIn: this.presignExpiresSec,
    });
    return {
      url,
      method: 'PUT',
      headers: { 'Content-Type': params.contentType },
      expiresInSec: this.presignExpiresSec,
    };
  }

  async presignGet(key: string): Promise<string> {
    const cmd = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return getSignedUrl(this.publicClient, cmd, {
      expiresIn: this.presignExpiresSec,
    });
  }

  async headObject(key: string): Promise<HeadObjectResult> {
    try {
      const res = await this.internalClient.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        exists: true,
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : null,
        etag: res.ETag ?? null,
        contentType: res.ContentType ?? null,
      };
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err) {
        const name = String((err as { name: unknown }).name);
        if (name === 'NotFound' || name === 'NoSuchKey') {
          return { exists: false, contentLength: null, etag: null, contentType: null };
        }
      }
      this.logger.error(`headObject failed key=${key}: ${(err as Error).message}`);
      throw err;
    }
  }

  /**
   * Direct server-side upload. Used by the worker when saving ComfyUI outputs.
   */
  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<void> {
    await this.internalClient.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
        ContentLength: params.body.length,
      }),
    );
  }

  /**
   * Delete an object from S3. Best-effort — callers should handle failures.
   */
  async deleteObject(key: string): Promise<void> {
    await this.internalClient.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  /**
   * Download object body as a Buffer (used by worker to forward user input
   * images to ComfyUI's /upload/image endpoint).
   */
  async getObjectBytes(key: string): Promise<Buffer> {
    const res = await this.internalClient.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!res.Body) throw new Error(`empty body for key=${key}`);
    const chunks: Buffer[] = [];
    // @ts-expect-error AWS SDK body type is a Readable / ReadableStream web; cast to async iterable
    for await (const chunk of res.Body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async getObjectStream(key: string): Promise<GetObjectStreamResult> {
    const res = await this.internalClient.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!res.Body) throw new Error(`empty body for key=${key}`);

    const body =
      res.Body instanceof Readable
        ? res.Body
        : Readable.from(res.Body as AsyncIterable<Uint8Array>);

    return {
      body,
      contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : null,
      etag: res.ETag ?? null,
      contentType: res.ContentType ?? null,
    };
  }
}
