import { Router } from "express";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { config } from "../config.js";
import { AppError, asyncHandler } from "../errors.js";

const router = Router();

function issueToken(user) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

router.post("/register", asyncHandler(async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || typeof password !== "string" ||
      password.length < 12 || password.length > 128) {
    throw new AppError(400, "A valid email and password of 12 to 128 characters are required");
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new AppError(400, "A valid email address is required");
  }
  if (await User.exists({ email: normalizedEmail })) throw new AppError(409, "Email is already registered");
  const passwordHash = await User.hashPassword(password);
  const user = await User.create({
    email: normalizedEmail,
    passwordHash,
    quotaBytes: config.defaultStorageQuotaBytes
  });
  res.status(201).json({
    token: issueToken(user),
    user: { id: user.id, email: user.email, quotaBytes: user.quotaBytes }
  });
}));

router.post("/login", asyncHandler(async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || typeof password !== "string") {
    throw new AppError(400, "Email and password are required");
  }
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash");
  if (!user || !(await user.verifyPassword(password))) {
    throw new AppError(401, "Invalid email or password");
  }
  res.json({
    token: issueToken(user),
    user: { id: user.id, email: user.email, quotaBytes: user.quotaBytes }
  });
}));

export default router;
