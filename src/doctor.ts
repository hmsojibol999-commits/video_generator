import fs from "node:fs";
import path from "node:path";
import { config, marker } from "./config.js";
import { run } from "./exec.js";
import { loadPresets } from "./presets.js";

export async function runDoctor(deep = false): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const good = (m: string) => lines.push(`OK   ${m}`);
  const bad = (m: string) => { ok = false; lines.push(`FIX  ${m}`); };
  const warn = (m: string) => lines.push(`WARN ${m}`);

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 18) good(`Node ${process.versions.node}`); else bad(`Node ${process.versions.node} is too old. Install Node 20 or 22 LTS from https://nodejs.org`);

  for (const [name, bin] of [["FFmpeg", config.ffmpeg], ["FFprobe", config.ffprobe]] as const) {
    try {
      const { stdout } = await run(bin, ["-version"], 15000);
      good(`${name}: ${stdout.split("\n")[0].slice(0, 60)}`);
    } catch {
      bad(`${name} not found (${bin}). Install FFmpeg (SETUP.md step 2) or set ${name.toUpperCase()}_PATH in .env to its full path.`);
    }
  }

  const testKey = async (label: string, url: string, headers: Record<string, string>, required: boolean) => {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
      if (res.ok) good(`${label} key works`);
      else if (res.status === 401 || res.status === 403 || res.status === 400) (required ? bad : warn)(`${label} key was rejected (${res.status}). Copy it again into .env without spaces.`);
      else warn(`${label} answered ${res.status}; try again later.`);
    } catch {
      warn(`Could not reach ${label} (no internet or firewall).`);
    }
  };
  if (!config.pexelsKey) bad("PEXELS_API_KEY is empty. Get a free key at https://www.pexels.com/api/ and paste it into .env");
  else await testKey("Pexels", "https://api.pexels.com/videos/search?query=ocean&per_page=1", { Authorization: config.pexelsKey }, true);
  if (!config.pixabayKey) warn("PIXABAY_API_KEY not set (optional footage fallback).");
  else await testKey("Pixabay", `https://pixabay.com/api/videos/?key=${encodeURIComponent(config.pixabayKey)}&q=ocean&per_page=3`, {}, false);

  for (const d of [config.outputDir, config.cacheDir, config.jobsDir]) {
    try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); }
    catch { bad(`Folder not writable: ${d}`); }
  }
  try {
    const s = fs.statfsSync(config.cacheDir);
    const gb = (s.bavail * s.bsize) / 1e9;
    if (gb < 1) bad(`Only ${gb.toFixed(1)} GB free disk space. Free at least 5 GB.`);
    else if (gb < 5) warn(`${gb.toFixed(1)} GB free disk space; 5 GB+ recommended.`);
    else good(`${gb.toFixed(0)} GB free disk space`);
  } catch { warn("Could not read free disk space."); }

  const presets = loadPresets();
  if (presets.size) good(`Presets: ${[...presets.keys()].join(", ")}`); else bad(`No valid presets in ${config.presetsDir}`);

  const missing: string[] = [];
  for (const m of ["@modelcontextprotocol/sdk/server/mcp.js", "@remotion/renderer", "@remotion/bundler", "@remotion/install-whisper-cpp", "kokoro-js"]) {
    try { await import(m); } catch { missing.push(m); }
  }
  if (missing.length) bad(`Missing packages (${missing.join(", ")}). Run: npm install`); else good("npm packages installed");

  if (fs.existsSync(marker("kokoro"))) good("Voice model (Kokoro) downloaded");
  else if (deep && !missing.includes("kokoro-js")) {
    try {
      const { getTTS } = await import("./tts.js");
      const tts = await getTTS();
      await tts.generate("Test.", { voice: config.voice });
      fs.writeFileSync(marker("kokoro"), new Date().toISOString());
      good("Voice model (Kokoro) loaded");
    } catch (e) { bad(`Voice model failed to load: ${(e as Error).message.slice(0, 150)}`); }
  } else warn("Voice model not downloaded yet. Run: npm run setup (or it downloads ~90 MB on the first video).");

  if (fs.existsSync(path.join(config.whisperDir, `ggml-${config.whisperModel}.bin`))) good(`whisper.cpp + ${config.whisperModel} model ready`);
  else warn("whisper.cpp not installed: captions will use estimated timing. Run: npm run setup");

  if (fs.existsSync(marker("browser"))) good("Remotion browser ready");
  else warn("Remotion browser not downloaded yet. Run: npm run setup (or it downloads on the first render).");

  const tracks = fs.existsSync(config.musicDir) ? fs.readdirSync(config.musicDir).filter((f) => /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f)).length : 0;
  (tracks ? good : warn)(`${tracks} music file(s) in ${config.musicDir}${tracks ? "" : " (music is skipped until you add some)"}`);

  lines.push(ok ? "RESULT: ready" : "RESULT: fix the FIX lines above, then run doctor again");
  return { ok, lines };
}
