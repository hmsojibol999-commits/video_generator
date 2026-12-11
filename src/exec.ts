import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { config } from "./config.js";

export class ExecError extends Error {}

export function run(cmd: string, args: string[], timeoutMs = 0): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      reject(new ExecError(`${cmd} could not start: ${(e as Error).message}`));
      return;
    }
    let out = "";
    let err = "";
    child.stdout!.on("data", (d) => { out += d; if (out.length > 1_000_000) out = out.slice(-1_000_000); });
    child.stderr!.on("data", (d) => { err += d; if (err.length > 200_000) err = err.slice(-200_000); });
    const timer = timeoutMs ? setTimeout(() => child.kill("SIGKILL"), timeoutMs) : null;
    child.on("error", (e) => {
      if (timer) clearTimeout(timer);
      reject(new ExecError(`${path.basename(cmd)} could not start (${e.message}). Is it installed?`));
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(new ExecError(`${path.basename(cmd)} failed (${code}): ${err.trim().split("\n").slice(-3).join(" | ").slice(-400)}`));
    });
  });
}

export const ffmpeg = (args: string[]) => run(config.ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", ...args]);

export async function probeDuration(file: string): Promise<number> {
  const { stdout } = await run(config.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  const d = parseFloat(stdout.trim());
  if (!Number.isFinite(d)) throw new ExecError(`Could not read duration of ${path.basename(file)}`);
  return d;
}

/** One short line, max 300 chars, for tool responses. */
export function summarizeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/\s+/g, " ").trim().slice(0, 300) || "Unknown error";
}
