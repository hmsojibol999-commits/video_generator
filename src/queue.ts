import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { store } from "./jobs.js";

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "worker.js");
const LOCK = () => path.join(config.cacheDir, "render.lock");

export function alive(pid?: number): boolean {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/** Global lock so only one render runs at a time, even with several server instances (Desktop + Code). */
function acquireLock(): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(LOCK(), String(process.pid), { flag: "wx" });
      return true;
    } catch {
      const pid = Number(fs.readFileSync(LOCK(), "utf8").trim() || 0);
      if (pid === process.pid) return true;
      if (alive(pid)) return false;
      fs.rmSync(LOCK(), { force: true });
    }
  }
  return false;
}
const releaseLock = () => { try { if (Number(fs.readFileSync(LOCK(), "utf8")) === process.pid) fs.rmSync(LOCK()); } catch { /* none */ } };

/** Runs one job at a time, each in its own worker process (isolates Chrome/ONNX output and crashes). */
export class RenderQueue {
  private q: string[] = [];
  private active: string | null = null;

  init(): void {
    fs.mkdirSync(config.cacheDir, { recursive: true });
    for (const j of store.list()) {
      if (j.status === "running" && !alive(j.workerPid)) { j.status = "queued"; j.stage = "requeued after restart"; store.save(j); }
      if (j.status === "queued") this.q.push(j.id);
    }
    setInterval(() => this.tick(), 3000).unref();
    process.on("exit", releaseLock);
    this.tick();
  }
  enqueue(id: string): void {
    if (!this.q.includes(id)) this.q.push(id);
    this.tick();
  }
  private tick(): void {
    if (this.active || !this.q.length || !acquireLock()) return;
    const id = this.q.shift()!;
    const job = store.load(id);
    if (!job || job.status !== "queued") { releaseLock(); setImmediate(() => this.tick()); return; }
    this.active = id;
    fs.mkdirSync(store.jobDir(id), { recursive: true });
    const fd = fs.openSync(store.logPath(id), "a");
    const child = spawn(process.execPath, [WORKER, id], { stdio: ["ignore", fd, fd], windowsHide: true });
    job.status = "running";
    job.workerPid = child.pid;
    store.save(job);
    let finished = false;
    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      try { fs.closeSync(fd); } catch { /* closed */ }
      const j = store.load(id);
      if (j && j.status === "running") {
        j.status = "error";
        j.error = `Worker stopped unexpectedly (exit ${code}). See log_path.`;
        store.save(j);
      }
      this.active = null;
      releaseLock();
      this.tick();
    };
    child.on("exit", finish);
    child.on("error", () => finish(-1));
  }
}

export const queue = new RenderQueue();
