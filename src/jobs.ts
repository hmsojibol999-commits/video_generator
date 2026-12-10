import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import type { Spec } from "./spec.js";

export type JobStatus = "queued" | "running" | "done" | "error";
export type Credit = { provider: string; id: string; author: string; authorUrl?: string; pageUrl: string };
export type SceneState = { id: string; key: string; duration: number; captions: "whisper" | "estimate"; footage: Credit | null; file: string };
export interface Job {
  id: string; status: JobStatus; progress: number; stage: string; createdAt: string; updatedAt: string;
  spec: Spec; scenes: Record<string, SceneState>; outputPath?: string; error?: string;
  forceScenes?: string[]; workerPid?: number;
}

const ID = /^[a-z0-9]{6,32}$/;

export class JobStore {
  private lastSave = 0;
  constructor(public dir: string) {}
  jobDir(id: string) { return path.join(this.dir, id); }
  logPath(id: string) { return path.join(this.jobDir(id), "log.txt"); }

  create(spec: Spec): Job {
    const now = new Date().toISOString();
    const id = Date.now().toString(36) + crypto.randomBytes(3).toString("hex");
    const job: Job = { id, status: "queued", progress: 0, stage: "queued", createdAt: now, updatedAt: now, spec, scenes: {} };
    this.save(job);
    return job;
  }
  load(id: string): Job | null {
    if (!ID.test(id)) return null;
    try { return JSON.parse(fs.readFileSync(path.join(this.jobDir(id), "job.json"), "utf8")) as Job; } catch { return null; }
  }
  save(job: Job): void {
    fs.mkdirSync(this.jobDir(job.id), { recursive: true });
    job.updatedAt = new Date().toISOString();
    const file = path.join(this.jobDir(job.id), "job.json");
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(job, null, 1));
    fs.renameSync(tmp, file);
    this.lastSave = Date.now();
  }
  /** Progress updates are saved at most every 750 ms. */
  progress(job: Job, p: number, stage: string): void {
    job.progress = Math.max(0, Math.min(1, p));
    job.stage = stage;
    if (Date.now() - this.lastSave > 750) this.save(job);
  }
  list(): Job[] {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).map((id) => this.load(id)).filter((j): j is Job => !!j)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

export const store = new JobStore(config.jobsDir);
