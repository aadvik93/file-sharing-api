import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { access, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-the-api";
process.env.MAX_FILE_SIZE_BYTES = "1024";
process.env.DEFAULT_STORAGE_QUOTA_BYTES = "1024";
process.env.MAX_SHARE_DURATION_HOURS = "48";

let mongo;
let app;
let User;
let File;
let ShareLink;
let storagePath;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  storagePath = await mkdtemp(path.join(os.tmpdir(), "file-sharing-api-"));
  process.env.MONGODB_URI = mongo.getUri();
  process.env.LOCAL_STORAGE_PATH = storagePath;
  app = (await import("../src/app.js")).default;
  ({ default: User } = await import("../src/models/User.js"));
  ({ default: File } = await import("../src/models/File.js"));
  ({ default: ShareLink } = await import("../src/models/ShareLink.js"));
  const mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongo.getUri());
  await Promise.all([User.init(), File.init(), ShareLink.init()]);
}, 120_000);

afterAll(async () => {
  if (mongo) {
    const mongoose = (await import("mongoose")).default;
    await mongoose.disconnect();
    await mongo.stop();
  }
  if (storagePath) await rm(storagePath, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), File.deleteMany({}), ShareLink.deleteMany({})]);
});

async function createAccount(email) {
  const response = await request(app).post("/api/auth/register").send({
    email,
    password: "correct-horse-battery"
  });
  expect(response.status).toBe(201);
  return response.body.token;
}

async function uploadPdf(token, body = "private document") {
  return request(app)
    .post("/api/files")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", Buffer.from(body), { filename: "notes.pdf", contentType: "application/pdf" });
}

describe("File Sharing API", () => {
  it("registers and logs in without exposing password hashes", async () => {
    const token = await createAccount("Owner@Example.com");
    const login = await request(app).post("/api/auth/login").send({
      email: "owner@example.com",
      password: "correct-horse-battery"
    });

    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
    expect(await User.findOne({ email: "owner@example.com" }).select("+passwordHash")).toMatchObject({
      email: "owner@example.com"
    });
    expect(token).toBeTruthy();
    expect(login.body.user).not.toHaveProperty("passwordHash");
  });

  it("enforces authenticated ownership for file metadata and downloads", async () => {
    const ownerToken = await createAccount("owner@example.com");
    const otherToken = await createAccount("other@example.com");
    const uploaded = await uploadPdf(ownerToken);
    expect(uploaded.status).toBe(201);
    const fileId = uploaded.body.file.id;

    expect((await request(app).get(`/api/files/${fileId}`).set("Authorization", `Bearer ${otherToken}`)).status)
      .toBe(404);
    const download = await request(app).get(`/api/files/${fileId}/download`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(download.body.toString()).toBe("private document");
    const listing = await request(app).get("/api/files").set("Authorization", `Bearer ${ownerToken}`);
    expect(listing.body.storage.usedBytes).toBe(Buffer.byteLength("private document"));
    expect((await request(app).get("/api/files").set("Authorization", `Bearer ${otherToken}`)).body.files)
      .toHaveLength(0);
  });

  it("applies MIME type, file size, and storage quota limits", async () => {
    const token = await createAccount("limits@example.com");
    expect((await uploadPdf(token, "x".repeat(1025))).status).toBe(413);
    expect((await request(app).post("/api/files").set("Authorization", `Bearer ${token}`)
      .attach("file", Buffer.from("<html/>"), { filename: "page.html", contentType: "text/html" })).status).toBe(415);
    expect((await uploadPdf(token, "x".repeat(1024))).status).toBe(201);
    expect((await uploadPdf(token, "x")).status).toBe(413);
  });

  it("protects share links with passwords and rejects revoked or expired links", async () => {
    const token = await createAccount("sharing@example.com");
    const uploaded = await uploadPdf(token, "shared content");
    const created = await request(app).post(`/api/files/${uploaded.body.file.id}/shares`)
      .set("Authorization", `Bearer ${token}`)
      .set("Host", "attacker.example")
      .send({ expiresInHours: 1, password: "strong-share-pass" });
    expect(created.status).toBe(201);
    expect(created.body.url).toMatch(/^\/api\/shares\//);
    expect(created.body.url).not.toContain("attacker.example");
    const sharePath = new URL(created.body.url, "http://localhost").pathname;

    expect((await request(app).get(sharePath)).status).toBe(401);
    const sharedDownload = await request(app).get(sharePath).set("X-Share-Password", "strong-share-pass");
    expect(sharedDownload.status).toBe(200);
    expect(sharedDownload.body.toString()).toBe("shared content");

    await ShareLink.updateOne({}, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).get(sharePath).set("X-Share-Password", "strong-share-pass")).status).toBe(404);
  });

  it("soft-deletes files and immediately invalidates their share links", async () => {
    const token = await createAccount("delete@example.com");
    const uploaded = await uploadPdf(token);
    const fileId = uploaded.body.file.id;
    const created = await request(app).post(`/api/files/${fileId}/shares`)
      .set("Authorization", `Bearer ${token}`).send({});
    const sharePath = new URL(created.body.url, "http://localhost").pathname;

    expect((await request(app).delete(`/api/files/${fileId}`).set("Authorization", `Bearer ${token}`)).status)
      .toBe(204);
    expect((await request(app).get(`/api/files/${fileId}`).set("Authorization", `Bearer ${token}`)).status)
      .toBe(404);
    expect((await request(app).get(sharePath)).status).toBe(404);
    expect(await File.countDocuments({ deletedAt: { $ne: null } })).toBe(1);
    const listing = await request(app).get("/api/files").set("Authorization", `Bearer ${token}`);
    expect(listing.body.storage.usedBytes).toBe(0);
  });

  it("permanently removes expired links and old soft-deleted file bytes during cleanup", async () => {
    const token = await createAccount("cleanup@example.com");
    const uploaded = await uploadPdf(token);
    const fileId = uploaded.body.file.id;
    await request(app).post(`/api/files/${fileId}/shares`)
      .set("Authorization", `Bearer ${token}`).send({});
    await request(app).delete(`/api/files/${fileId}`).set("Authorization", `Bearer ${token}`);

    const storedFile = await File.findById(fileId);
    const pastRetention = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await File.updateOne({ _id: fileId }, { deletedAt: pastRetention });
    await ShareLink.updateOne({}, { expiresAt: pastRetention });
    const { cleanupExpiredData } = await import("../src/services/cleanup.js");

    await expect(access(path.join(storagePath, storedFile.storageKey))).resolves.toBeUndefined();
    await expect(cleanupExpiredData()).resolves.toEqual({ removedShareLinks: 1, removedFiles: 1 });
    await expect(access(path.join(storagePath, storedFile.storageKey))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await File.countDocuments({ _id: fileId })).toBe(0);
    expect(await ShareLink.countDocuments({})).toBe(0);
  });
});
