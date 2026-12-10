// GitHub Actions entry point. The video is rendered locally on the ephemeral runner.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const externalJobId = process.env.DOCUVIDEO_JOB_ID ?? "";
const rawSpec = process.env.DOCUVIDEO_SPEC_JSON ?? "";

if (!/^[a-f0-9]{32}$/.test(externalJobId)) {
  console.error("ERROR: DOCUVIDEO_JOB_ID must be a 32-character lowercase hexadecimal ID.");
  process.exit(2);
}
if (!rawSpec) {
  console.error("ERROR: DOCUVIDEO_SPEC_JSON is empty.");
  process.exit(2);
}

const { ensureDirs } = await import("../dist/config.js");
const { validateSpec } = await import("../dist/spec.js");
const { loadPresets } = await import("../dist/presets.js");
const { store } = await import("../dist/jobs.js");
const { runPipeline } = await import("../dist/pipeline.js");
const { probeDuration } = await import("../dist/exec.js");

ensureDirs();
const validation = validateSpec(rawSpec, [...loadPresets().keys()]);
if (!validation.ok) {
  console.error(`ERROR: Invalid video spec: ${validation.error}`);
  process.exit(2);
}

const job = store.create(validation.spec);
job.status = "running";
store.save(job);
console.log(`External job: ${externalJobId}`);
console.log(`Internal job: ${job.id}`);
console.log(`Title: ${validation.spec.title}`);
console.log(`Scenes: ${validation.spec.scenes.length}`);
console.log("Starting local render on the GitHub-hosted runner...");

let previousStage = "";
const timer = setInterval(() => {
  if (job.stage && job.stage !== previousStage) {
    previousStage = job.stage;
    console.log(`Progress: ${Math.round(job.progress * 100)}% - ${job.stage}`);
  }
}, 5000);

timer.unref();
try {
  await runPipeline(job, store, (message) => console.log(`[render] ${message}`));
  const videoPath = job.outputPath;
  if (!videoPath || !fs.existsSync(videoPath)) throw new Error("Render completed without creating output/video.mp4");
  const creditsPath = path.join(path.dirname(videoPath), "credits.txt");
  const duration = await probeDuration(videoPath);
  const size = fs.statSync(videoPath).size;
  const githubOutput = process.env.GITHUB_OUTPUT;
  if (githubOutput) {
    fs.appendFileSync(githubOutput, [
      `video_path=${videoPath}`,
      `credits_path=${fs.existsSync(creditsPath) ? creditsPath : ""}`,
      `duration_seconds=${duration.toFixed(2)}`,
      `video_bytes=${size}`,
      "",
    ].join("\n"));
  }
  console.log("RENDER_RESULT=SUCCESS");
  console.log(`VIDEO_PATH=${videoPath}`);
  console.log(`CREDITS_PATH=${fs.existsSync(creditsPath) ? creditsPath : ""}`);
  console.log(`VIDEO_DURATION_SECONDS=${duration.toFixed(2)}`);
  console.log(`VIDEO_BYTES=${size}`);
} catch (error) {
  job.status = "error";
  job.error = error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
  store.save(job);
  console.error("RENDER_RESULT=FAILED");
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
} finally {
  clearInterval(timer);
}
