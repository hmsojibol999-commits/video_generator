import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/** JSON with sorted keys, so equal content always gives the same hash. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort()
    .map((k) => JSON.stringify(k) + ":" + stableStringify(o[k])).join(",") + "}";
}

export function hashOf(...parts: unknown[]): string {
  return crypto.createHash("sha256").update(stableStringify(parts)).digest("hex").slice(0, 24);
}

const nonEmpty = (f: string) => { try { return fs.statSync(f).size > 0; } catch { return false; } };

export function createCache(baseDir: string) {
  function filePath(kind: string, key: string, ext: string): string {
    const d = path.join(baseDir, kind);
    fs.mkdirSync(d, { recursive: true });
    return path.join(d, key + ext);
  }
  /** Return target if it exists; otherwise produce it via a temp file (atomic rename). */
  async function file(target: string, produce: (tmp: string) => Promise<void>): Promise<{ path: string; hit: boolean }> {
    if (nonEmpty(target)) return { path: target, hit: true };
    const ext = path.extname(target);
    const tmp = `${target.slice(0, target.length - ext.length)}.tmp-${process.pid}-${Date.now()}${ext}`;
    try {
      await produce(tmp);
      if (!nonEmpty(tmp)) throw new Error(`Step produced no output for ${path.basename(target)}`);
      fs.renameSync(tmp, target);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    return { path: target, hit: false };
  }
  async function json<T>(target: string, produce: () => Promise<T>, maxAgeMs = 0): Promise<T> {
    try {
      const st = fs.statSync(target);
      if (!maxAgeMs || Date.now() - st.mtimeMs < maxAgeMs) return JSON.parse(fs.readFileSync(target, "utf8")) as T;
    } catch { /* miss */ }
    const value = await produce();
    const tmp = `${target}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, target);
    return value;
  }
  return { baseDir, path: filePath, file, json };
}

export const cache = createCache(config.cacheDir);
