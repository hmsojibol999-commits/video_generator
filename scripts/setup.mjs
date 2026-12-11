// One-time setup: creates .env and folders, downloads the voice model, whisper.cpp and Remotion's browser.
// Safe to run again; finished steps are skipped.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env");
if (!fs.existsSync(envFile)) {
  fs.copyFileSync(path.join(root, ".env.example"), envFile);
  console.log("Created .env from .env.example. Paste your PIXABAY_API_KEY into it.");
}
if (!fs.existsSync(path.join(root, "dist", "config.js"))) {
  console.error("Project is not built. Run: npm install");
  process.exit(1);
}
const { config, ensureDirs, marker } = await import("../dist/config.js");
ensureDirs();

async function step(name, fn) {
  process.stdout.write(`\n== ${name}\n`);
  try { await fn(); console.log("   done"); return true; }
  catch (e) { console.log(`   FAILED: ${e?.message ?? e}`); return false; }
}

const results = [];
results.push(await step("Voice model (Kokoro, ~90 MB download)", async () => {
  if (fs.existsSync(marker("kokoro"))) return console.log("   already downloaded");
  const { getTTS } = await import("../dist/tts.js");
  const tts = await getTTS();
  await tts.generate("Setup test.", { voice: config.voice });
  fs.writeFileSync(marker("kokoro"), new Date().toISOString());
}));
results.push(await step(`whisper.cpp ${config.whisperVersion} + ${config.whisperModel} model (for caption timing)`, async () => {
  const w = await import("@remotion/install-whisper-cpp");
  await w.installWhisperCpp({ to: config.whisperDir, version: config.whisperVersion });
  await w.downloadWhisperModel({ model: config.whisperModel, folder: config.whisperDir });
}));
results.push(await step("Remotion headless browser", async () => {
  const { ensureBrowser } = await import("@remotion/renderer");
  await ensureBrowser();
  fs.writeFileSync(marker("browser"), new Date().toISOString());
}));

console.log(results.every(Boolean)
  ? "\nSetup finished. Now run: npm run doctor"
  : "\nSome steps failed (see above). The server still works; whisper failures only make caption timing less exact. Run: npm run doctor");
