import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { type FileStorage, isStorageKey } from "./storage.ts";

/** Files on local disk under `root`: `<root>/files/<uuid>`, `<root>/imports/<uuid>` and `<root>/incoming/<uuid>`. */
export class LocalDiskStorage implements FileStorage {
  constructor(readonly root: string) {}

  private path(key: string): string {
    if (!isStorageKey(key)) throw new Error(`Invalid storage key: ${key}`);
    return join(this.root, key);
  }

  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, size: number): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    // Write to a temporary name and rename, so a failed or short write never leaves a readable file.
    const temp = `${target}.${randomUUID()}.part`;
    let written = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        written += chunk.length;
        if (written > size) done(new Error(`Expected ${size} bytes, got more`));
        else done(null, chunk);
      },
    });
    const source = body instanceof Uint8Array
      ? Readable.from([Buffer.from(body)])
      : Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]);
    try {
      await pipeline(source, count, createWriteStream(temp, { flags: "wx" }));
      if (written !== size) throw new Error(`Expected ${size} bytes, got ${written}`);
      await rename(temp, target);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
  }

  async get(key: string): Promise<ReadableStream<Uint8Array> | null> {
    const target = this.path(key);
    try {
      await stat(target);
    } catch {
      return null;
    }
    return Readable.toWeb(createReadStream(target)) as unknown as ReadableStream<Uint8Array>;
  }

  async exists(key: string): Promise<boolean> {
    return stat(this.path(key)).then((s) => s.isFile(), () => false);
  }

  async size(key: string): Promise<number | null> {
    try {
      const s = await stat(this.path(key));
      return s.isFile() ? s.size : null;
    } catch {
      return null;
    }
  }

  async move(from: string, to: string): Promise<void> {
    const source = this.path(from);
    const target = this.path(to);
    await mkdir(dirname(target), { recursive: true });
    await rename(source, target);
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  /** Deletes incoming/ files older than `maxAgeMs`: uploads that were never finished. */
  async sweepIncoming(maxAgeMs: number, now = Date.now()): Promise<void> {
    const dir = join(this.root, "incoming");
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    await Promise.all(names.map(async (name) => {
      const path = join(dir, name);
      const s = await stat(path).catch(() => null);
      if (s && now - s.mtimeMs > maxAgeMs) await rm(path, { force: true });
    }));
  }
}
