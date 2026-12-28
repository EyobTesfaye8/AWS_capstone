import crypto from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getS3Client, s3Config } from '../config/s3';
import { ServiceUnavailableError } from '../utils/errors.util';
import { logger } from '../utils/logger.util';

export async function uploadScanImage(params: {
  farmId: string;
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
}): Promise<{ imageKey: string }> {
  if (!s3Config.isConfigured) {
    throw new ServiceUnavailableError(
      'Object storage is not configured (using "testing" placeholder)',
      'STORAGE_NOT_CONFIGURED',
    );
  }

  const ext = params.mimeType === 'image/png' ? 'png' : 'jpg';
  const imageKey = `scans/${params.farmId}/${crypto.randomUUID()}.${ext}`;

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: s3Config.bucket,
      Key: imageKey,
      Body: params.buffer,
      ContentType: params.mimeType,
    }),
  );

  return { imageKey };
}

export async function getSignedImageUrl(imageKey: string): Promise<string | null> {
  if (!s3Config.isConfigured) {
    return null;
  }

  const command = new GetObjectCommand({
    Bucket: s3Config.bucket,
    Key: imageKey,
  });

  return getSignedUrl(getS3Client(), command, {
    expiresIn: s3Config.signedUrlTtlSeconds,
  });
}

export async function deleteObjectBestEffort(imageKey: string): Promise<void> {
  if (!s3Config.isConfigured) {
    return;
  }

  try {
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: s3Config.bucket,
        Key: imageKey,
      }),
    );
  } catch (err) {
    logger.warn({ err, imageKey }, 'Best-effort S3 object deletion failed');
  }
}
