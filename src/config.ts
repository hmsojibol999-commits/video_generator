import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Project root (the folder that contains package.json), independent of the current working directory. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Minimal .env loader (no dependency, never prints to stdout). Existing env vars win. */
export function loadEnvFile(file: string): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined || process.env[m[1]] === "") process.env[m[1]] = v;
  }
}
loadEnvFile(path.join(ROOT, ".env"));

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const dir = (k: string, d: string) => path.resolve(ROOT, env(k, d));

/** GUI apps on macOS often lack Homebrew in PATH, so look in the usual places. */
function findTool(name: string, override: string): string {
  if (override) return override;
  const candidates = process.platform === "darwin"
    ? [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]
    : process.platform === "linux" ? [`/usr/bin/${name}`, `/usr/local/bin/${name}`] : [];
  return candidates.find((c) => fs.existsSync(c)) ?? name;
}

const cacheDir = dir("CACHE_DIR", "cache");
export const config = {
  pexelsKey: env("PEXELS_API_KEY"),
  pixabayKey: env("PIXABAY_API_KEY"),
  outputDir: dir("OUTPUT_DIR", "output"),
  cacheDir,
  jobsDir: dir("JOBS_DIR", "jobs"),
  musicDir: dir("MUSIC_DIR", "music"),
  presetsDir: path.join(ROOT, "presets"),
  voice: env("KOKORO_VOICE", "af_heart"),
  ttsModel: "onnx-community/Kokoro-82M-v1.0-ONNX",
  ttsDtype: env("KOKORO_DTYPE", "q8"),
  whisperModel: env("WHISPER_MODEL", "base.en"),
  whisperVersion: "1.5.5",
  whisperDir: path.join(cacheDir, "whisper.cpp"),
  ffmpeg: findTool("ffmpeg", env("FFMPEG_PATH")),
  ffprobe: findTool("ffprobe", env("FFPROBE_PATH")),
  renderConcurrency: env("RENDER_CONCURRENCY") ? Number(env("RENDER_CONCURRENCY")) : null,
  fps: 30,
};

export function ensureDirs(): void {
  for (const d of [config.outputDir, config.cacheDir, config.jobsDir, config.musicDir]) fs.mkdirSync(d, { recursive: true });
}

export const marker = (name: string) => path.join(config.cacheDir, `.ready-${name}`);
