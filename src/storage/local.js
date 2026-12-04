import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";

export class LocalStorage {
  constructor(rootPath) {
    this.rootPath = path.resolve(rootPath);
  }

  async put(sourcePath) {
    await mkdir(this.rootPath, { recursive: true });
    const key = randomUUID();
    await pipeline(
      createReadStream(sourcePath),
      createWriteStream(path.join(this.rootPath, key), { flags: "wx" })
    );
    return key;
  }

  get(key) {
    return createReadStream(this.#resolve(key));
  }

  async delete(key) {
    try {
      await unlink(this.#resolve(key));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  #resolve(key) {
    if (!/^[\da-f-]{36}$/i.test(key)) throw new Error("Invalid storage key");
    const fullPath = path.resolve(this.rootPath, key);
    if (!fullPath.startsWith(`${this.rootPath}${path.sep}`)) throw new Error("Invalid storage key");
    return fullPath;
  }
}
