import { S3Client, type S3ClientConfig } from '@aws-sdk/client-s3';
import { env, isTestingValue, type AppEnv, type StorageProvider } from './env';

export interface ResolvedStorageConfig {
  provider: StorageProvider;
  region: string;
  bucket: string;
  endpoint: string | undefined;
  signedUrlTtlSeconds: number;
  isConfigured: boolean;
}

export function resolveStorageConfig(source: AppEnv): ResolvedStorageConfig {
  if (source.STORAGE_PROVIDER === 'aws') {
    return {
      provider: 'aws',
      region: source.AWS_REGION,
      bucket: source.S3_BUCKET,
      endpoint: source.S3_ENDPOINT || undefined,
      signedUrlTtlSeconds: source.S3_SIGNED_URL_TTL_SECONDS,
      isConfigured: true,
    };
  }

  if (source.STORAGE_PROVIDER === 'r2') {
    return {
      provider: 'r2',
      region: source.R2_REGION || 'auto',
      bucket: source.R2_BUCKET,
      endpoint: source.R2_ENDPOINT,
      signedUrlTtlSeconds: source.S3_SIGNED_URL_TTL_SECONDS,
      isConfigured: true,
    };
  }

  return {
    provider: 'testing',
    region: 'testing',
    bucket: 'testing',
    endpoint: undefined,
    signedUrlTtlSeconds: source.S3_SIGNED_URL_TTL_SECONDS,
    isConfigured: false,
  };
}

export function buildS3ClientConfig(source: AppEnv): S3ClientConfig {
  if (source.STORAGE_PROVIDER === 'r2') {
    return {
      region: source.R2_REGION || 'auto',
      endpoint: source.R2_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: source.R2_ACCESS_KEY_ID,
        secretAccessKey: source.R2_SECRET_ACCESS_KEY,
      },
      // Avoid AWS SDK v3.729+ default CRC32 headers/query params that can break R2 uploads/presigns
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    };
  }

  const config: S3ClientConfig = {
    region: source.AWS_REGION,
    forcePathStyle: source.S3_FORCE_PATH_STYLE,
  };

  if (source.S3_ENDPOINT) {
    config.endpoint = source.S3_ENDPOINT;
  }

  // In production on EC2, empty AWS keys defer to the attached IAM instance role.
  if (!isTestingValue(source.AWS_ACCESS_KEY_ID) && !isTestingValue(source.AWS_SECRET_ACCESS_KEY)) {
    config.credentials = {
      accessKeyId: source.AWS_ACCESS_KEY_ID,
      secretAccessKey: source.AWS_SECRET_ACCESS_KEY,
    };
  }

  return config;
}

export const s3Config: ResolvedStorageConfig = resolveStorageConfig(env);

let clientInstance: S3Client | null = null;

export function getS3Client(): S3Client {
  if (clientInstance) return clientInstance;
  clientInstance = new S3Client(buildS3ClientConfig(env));
  return clientInstance;
}
