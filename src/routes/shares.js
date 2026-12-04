import { Router } from "express";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import ShareLink from "../models/ShareLink.js";
import File from "../models/File.js";
import { AppError, asyncHandler } from "../errors.js";
import { createStorage } from "../storage/index.js";

const router = Router();
const storage = createStorage();

router.get("/:token", asyncHandler(async (req, res) => {
  const tokenHash = createHash("sha256").update(req.params.token).digest("hex");
  const share = await ShareLink.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
    revokedAt: null
  }).select("+passwordHash");
  if (!share) throw new AppError(404, "Share link not found or expired");
  if (share.passwordHash) {
    const password = req.get("x-share-password");
    if (typeof password !== "string" || !(await bcrypt.compare(password, share.passwordHash))) {
      throw new AppError(401, "A valid share password is required");
    }
  }
  const file = await File.findOne({ _id: share.file, deletedAt: null });
  if (!file) throw new AppError(404, "Shared file not found");
  res.set({
    "Content-Type": file.mimeType,
    "Content-Length": file.sizeBytes,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff"
  });
  const stream = await storage.get(file.storageKey);
  stream.on("error", (error) => {
    if (!res.headersSent) res.status(500).json({ error: "Unable to retrieve file" });
    else res.destroy(error);
  });
  stream.pipe(res);
}));

export default router;
