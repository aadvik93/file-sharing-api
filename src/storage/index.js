import { config } from "../config.js";
import { LocalStorage } from "./local.js";
import { S3Storage } from "./s3.js";

export function createStorage(driver = config.storageDriver) {
  if (driver === "local") return new LocalStorage(config.localStoragePath);
  if (driver === "s3") return new S3Storage(config.s3);
  throw new Error(`Unsupported storage driver: ${driver}`);
}
