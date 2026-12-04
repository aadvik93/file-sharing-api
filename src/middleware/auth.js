import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { config } from "../config.js";
import { AppError, asyncHandler } from "../errors.js";

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const authorization = req.get("authorization");
  if (!authorization?.startsWith("Bearer ")) throw new AppError(401, "Authentication required");
  let payload;
  try {
    payload = jwt.verify(authorization.slice(7), config.jwtSecret);
  } catch {
    throw new AppError(401, "Invalid or expired access token");
  }
  const user = await User.findById(payload.sub);
  if (!user) throw new AppError(401, "Invalid or expired access token");
  req.user = user;
  next();
});
