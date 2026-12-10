// Runs one job in its own process. stdout/stderr go to the job's log.txt (set up by the queue).
import { ensureDirs } from "./config.js";
import { summarizeError } from "./exec.js";
import { store } from "./jobs.js";
import { runPipeline } from "./pipeline.js";

const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);
const id = process.argv[2] ?? "";
const job = store.load(id);
if (!job) { log(`job ${id} not found`); process.exit(2); }

ensureDirs();
job.status = "running";
job.error = undefined;
job.workerPid = process.pid;
store.save(job);
log(`job ${id} started (${job.spec.scenes.length} scenes${job.forceScenes?.length ? `, forced: ${job.forceScenes.join(",")}` : ""})`);
try {
  await runPipeline(job, store, log);
  log(`done: ${job.outputPath}`);
  process.exit(0);
} catch (e) {
  log(`FAILED: ${(e as Error).stack ?? e}`);
  job.status = "error";
  job.error = summarizeError(e);
  store.save(job);
  process.exit(1);
}
