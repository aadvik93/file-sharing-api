import File from "../models/File.js";
import ShareLink from "../models/ShareLink.js";
import { config } from "../config.js";
import { createStorage } from "../storage/index.js";

export async function cleanupExpiredData(storage = createStorage(), now = new Date()) {
  const { deletedCount: removedShareLinks } = await ShareLink.deleteMany({ expiresAt: { $lte: now } });
  const cutoff = new Date(now.getTime() - config.deletedFileRetentionDays * 24 * 60 * 60 * 1000);
  const expiredFiles = await File.find({ deletedAt: { $ne: null, $lte: cutoff } });
  for (const file of expiredFiles) {
    await storage.delete(file.storageKey);
    await File.deleteOne({ _id: file._id, deletedAt: { $lte: cutoff } });
  }
  return { removedShareLinks, removedFiles: expiredFiles.length };
}
