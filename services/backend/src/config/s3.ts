import { S3Client, type S3ClientConfig } from '@aws-sdk/client-s3';
import { env, isTestingValue } from './env';

export const s3Config = {
  region: env.AWS_REGION,
  bucket: env.S3_BUCKET,
  signedUrlTtlSeconds: env.S3_SIGNED_URL_TTL_SECONDS,
  isConfigured: !isTestingValue(env.AWS_REGION) && !isTestingValue(env.S3_BUCKET),
} as const;

let clientInstance: S3Client | null = null;

export function getS3Client(): S3Client {
  if (clientInstance) return clientInstance;

  const config: S3ClientConfig = {
    region: env.AWS_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  };

  if (env.S3_ENDPOINT) {
    config.endpoint = env.S3_ENDPOINT;
  }

  // In production on EC2, empty AWS keys defer to the attached IAM instance role.
  if (!isTestingValue(env.AWS_ACCESS_KEY_ID) && !isTestingValue(env.AWS_SECRET_ACCESS_KEY)) {
    config.credentials = {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    };
  }

  clientInstance = new S3Client(config);
  return clientInstance;
}
