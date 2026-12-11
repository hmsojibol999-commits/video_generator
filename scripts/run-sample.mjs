// Renders examples/sample-spec.json (or a spec path you pass) without Claude. Usage: npm run sample [-- path/to/spec.json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const specPath = path.resolve(process.argv[2] ?? path.join(root, "examples", "sample-spec.json"));
const { ensureDirs } = await import("../dist/config.js");
const { validateSpec } = await import("../dist/spec.js");
const { loadPresets } = await import("../dist/presets.js");
const { store } = await import("../dist/jobs.js");
const { runPipeline } = await import("../dist/pipeline.js");
const { probeDuration } = await import("../dist/exec.js");

ensureDirs();
const v = validateSpec(fs.readFileSync(specPath, "utf8"), [...loadPresets().keys()]);
if (!v.ok) { console.error("Invalid spec:", v.error); process.exit(1); }
const job = store.create(v.spec);
job.status = "running";
console.log(`Job ${job.id}: rendering ${v.spec.scenes.length} scenes (this takes a few minutes)...`);
const t0 = Date.now();
let lastStage = "";
const timer = setInterval(() => {
  if (job.stage !== lastStage) { lastStage = job.stage; console.log(`  ${Math.round(job.progress * 100)}%  ${job.stage}`); }
}, 1000);
try {
  await runPipeline(job, store, (m) => console.log("  " + m));
  clearInterval(timer);
  const d = await probeDuration(job.outputPath);
  const voice = Object.values(job.scenes).reduce((s, x) => s + x.duration, 0);
  console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  console.log(`Video:   ${job.outputPath}`);
  console.log(`Credits: ${path.join(path.dirname(job.outputPath), "credits.txt")}`);
  console.log(`Length:  ${d.toFixed(1)} s (scenes total ${voice.toFixed(1)} s)`);
} catch (e) {
  clearInterval(timer);
  job.status = "error"; job.error = String(e?.message ?? e).slice(0, 300); store.save(job);
  console.error("\nFAILED:", e?.stack ?? e);
  process.exit(1);
}
