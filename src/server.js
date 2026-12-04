import mongoose from "mongoose";
import cron from "node-cron";
import app from "./app.js";
import { config, validateConfig } from "./config.js";
import { cleanupExpiredData } from "./services/cleanup.js";

validateConfig();
await mongoose.connect(config.mongoUri);
const server = app.listen(config.port, () => {
  console.log(`File Sharing API listening on port ${config.port}`);
});

cron.schedule(config.cleanupSchedule, () => {
  cleanupExpiredData().catch((error) => console.error("Scheduled cleanup failed:", error));
});

async function shutdown() {
  server.close();
  await mongoose.disconnect();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
