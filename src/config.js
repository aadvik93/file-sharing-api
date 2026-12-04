import "dotenv/config";

const integerFromEnv = (name, fallback) => {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
};

export const config = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: integerFromEnv("PORT", 3000),
  mongoUri: process.env.MONGODB_URI ?? "mongodb://localhost:27017/file-sharing-api",
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, ""),
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "1d",
  maxFileSizeBytes: integerFromEnv("MAX_FILE_SIZE_BYTES", 10 * 1024 * 1024),
  defaultStorageQuotaBytes: integerFromEnv("DEFAULT_STORAGE_QUOTA_BYTES", 100 * 1024 * 1024),
  maxShareDurationHours: integerFromEnv("MAX_SHARE_DURATION_HOURS", 168),
  deletedFileRetentionDays: integerFromEnv("DELETED_FILE_RETENTION_DAYS", 7),
  cleanupSchedule: process.env.CLEANUP_SCHEDULE ?? "0 * * * *",
  storageDriver: process.env.STORAGE_DRIVER ?? "local",
  localStoragePath: process.env.LOCAL_STORAGE_PATH ?? "./uploads",
  s3: {
    bucket: process.env.S3_BUCKET ?? "",
    region: process.env.S3_REGION ?? "",
    endpoint: process.env.S3_ENDPOINT || undefined,
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true"
  }
};

export function validateConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be set to a random secret of at least 32 characters");
  }
  if (!["local", "s3"].includes(config.storageDriver)) {
    throw new Error("STORAGE_DRIVER must be either 'local' or 's3'");
  }
  if (config.storageDriver === "s3" &&
      (!config.s3.bucket || !config.s3.region || !config.s3.accessKeyId || !config.s3.secretAccessKey)) {
    throw new Error("S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required for S3 storage");
  }
}
