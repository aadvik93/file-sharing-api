import { Router } from "express";
import multer from "multer";
import { mkdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import File from "../models/File.js";
import ShareLink from "../models/ShareLink.js";
import User from "../models/User.js";
import { config } from "../config.js";
import { requireAuth } from "../middleware/auth.js";
import { uploadLimiter, shareLimiter } from "../middleware/rateLimits.js";
import { AppError, asyncHandler } from "../errors.js";
import { createStorage } from "../storage/index.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";

const router = Router();
const uploadTempPath = path.join(tmpdir(), "file-sharing-api-upload-tmp");
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      mkdir(uploadTempPath, { recursive: true })
        .then(() => callback(null, uploadTempPath))
        .catch(callback);
    },
    filename: (_req, _file, callback) => callback(null, randomUUID())
  }),
  limits: { fileSize: config.maxFileSizeBytes, files: 1 }
});
const storage = createStorage();
const allowedTypes = new Set([
  "application/pdf", "application/zip", "application/json",
  "image/jpeg", "image/png", "image/gif", "image/webp",
  "text/plain", "text/csv", "text/markdown"
]);
const serializeFile = (file) => ({
  id: file.id,
  name: file.originalName,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
  createdAt: file.createdAt,
  updatedAt: file.updatedAt
});

router.use(requireAuth);

router.get("/", asyncHandler(async (req, res) => {
  const files = await File.find({ owner: req.user.id, deletedAt: null }).sort({ createdAt: -1 });
  res.json({
    files: files.map(serializeFile),
    storage: {
      usedBytes: req.user.usedBytes,
      quotaBytes: req.user.quotaBytes,
      remainingBytes: Math.max(0, req.user.quotaBytes - req.user.usedBytes)
    }
  });
}));

router.post("/", uploadLimiter, upload.single("file"), asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new AppError(400, "A file is required in the 'file' field");
  try {
    if (!allowedTypes.has(file.mimetype)) throw new AppError(415, "This file type is not allowed");
    const reservation = await User.findOneAndUpdate({
      _id: req.user._id,
      $expr: { $lte: [{ $add: ["$usedBytes", file.size] }, "$quotaBytes"] }
    }, { $inc: { usedBytes: file.size } });
    if (!reservation) throw new AppError(413, "Storage quota exceeded");

    let storageKey;
    let record;
    try {
      storageKey = await storage.put(file.path, file.mimetype, file.size);
      record = await File.create({
        owner: req.user._id,
        originalName: file.originalname.replace(/[\\/]/g, "_").slice(0, 255),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey
      });
    } catch (error) {
      if (storageKey) {
        try {
          await storage.delete(storageKey);
        } catch (cleanupError) {
          console.error("Failed to remove an untracked upload:", cleanupError);
        }
      }
      await User.updateOne({ _id: req.user._id }, { $inc: { usedBytes: -file.size } });
      throw error;
    }
    res.status(201).json({ file: serializeFile(record) });
  } finally {
    try {
      await unlink(file.path);
    } catch (error) {
      if (error.code !== "ENOENT") console.error("Failed to remove temporary upload:", error);
    }
  }
}));

router.get("/:fileId", asyncHandler(async (req, res) => {
  const file = await File.findOne({ _id: req.params.fileId, owner: req.user.id, deletedAt: null });
  if (!file) throw new AppError(404, "File not found");
  res.json({ file: serializeFile(file) });
}));

router.get("/:fileId/download", asyncHandler(async (req, res) => {
  const file = await File.findOne({ _id: req.params.fileId, owner: req.user.id, deletedAt: null });
  if (!file) throw new AppError(404, "File not found");
  res.set({
    "Content-Type": file.mimeType,
    "Content-Length": file.sizeBytes,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
    "X-Content-Type-Options": "nosniff"
  });
  const stream = await storage.get(file.storageKey);
  stream.on("error", (error) => {
    if (!res.headersSent) res.status(500).json({ error: "Unable to retrieve file" });
    else res.destroy(error);
  });
  stream.pipe(res);
}));

router.delete("/:fileId", asyncHandler(async (req, res) => {
  const file = await File.findOneAndUpdate(
    { _id: req.params.fileId, owner: req.user.id, deletedAt: null },
    { deletedAt: new Date() },
    { new: true }
  );
  if (!file) throw new AppError(404, "File not found");
  await User.updateOne({ _id: req.user._id }, { $inc: { usedBytes: -file.sizeBytes } });
  await ShareLink.updateMany({ file: file._id, revokedAt: null }, { revokedAt: new Date() });
  res.status(204).end();
}));

router.post("/:fileId/shares", shareLimiter, asyncHandler(async (req, res) => {
  const file = await File.findOne({ _id: req.params.fileId, owner: req.user.id, deletedAt: null });
  if (!file) throw new AppError(404, "File not found");
  const duration = Number(req.body?.expiresInHours ?? 24);
  if (!Number.isInteger(duration) || duration < 1 || duration > config.maxShareDurationHours) {
    throw new AppError(400, `expiresInHours must be between 1 and ${config.maxShareDurationHours}`);
  }
  const password = req.body?.password;
  if (password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 128)) {
    throw new AppError(400, "Share password must be between 8 and 128 characters");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + duration * 60 * 60 * 1000);
  await ShareLink.create({
    file: file._id,
    owner: req.user._id,
    tokenHash: createHash("sha256").update(token).digest("hex"),
    passwordHash: password ? await bcrypt.hash(password, 12) : undefined,
    expiresAt
  });
  const sharePath = `/api/shares/${token}`;
  res.status(201).json({
    url: `${config.publicBaseUrl}${sharePath}`,
    expiresAt,
    passwordProtected: Boolean(password)
  });
}));

router.delete("/:fileId/shares/:shareId", asyncHandler(async (req, res) => {
  const share = await ShareLink.findOneAndUpdate(
    { _id: req.params.shareId, file: req.params.fileId, owner: req.user.id, revokedAt: null },
    { revokedAt: new Date() }
  );
  if (!share) throw new AppError(404, "Share link not found");
  res.status(204).end();
}));

export default router;
