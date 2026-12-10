import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { cache, hashOf } from "./cache.js";
import { wordTimings } from "./captions.js";
import { startFileServer } from "./fileserver.js";
import { downloadFootage, searchFootage, type FootageHit } from "./footage.js";
import type { Credit, Job, JobStore, SceneState } from "./jobs.js";
import { LEAD_S, TAIL_S, addMusic, concatScenes, muxScene, normalizeClip } from "./media.js";
import { findMusic } from "./music.js";
import { loadPresets } from "./presets.js";
import { renderScene } from "./render.js";
import type { Scene, Spec } from "./spec.js";
import { slug } from "./text.js";
import { synthesize } from "./tts.js";

type Log = (m: string) => void;
type Dims = { w: number; h: number };

const credit = (h: FootageHit): Credit => ({ provider: h.provider, id: h.id, author: h.author, authorUrl: h.authorUrl, pageUrl: h.pageUrl });

async function footageFor(sc: Scene, seconds: number, aspect: Spec["aspect"], dims: Dims, used: Set<string>, log: Log) {
  let hits: FootageHit[] = [];
  try {
    hits = await searchFootage(sc.footage_query, 5, aspect === "9:16" ? "portrait" : "landscape");
  } catch (e) {
    log(`footage search failed for "${sc.footage_query}": ${(e as Error).message}`);
    if (/key/i.test((e as Error).message)) throw e;
  }
  if (!hits.length) { log(`no footage for "${sc.footage_query}", using a plain background`); return { clip: null, credit: null }; }
  let order: FootageHit[];
  if (sc.footage_pick !== undefined) {
    const p = hits[Math.min(sc.footage_pick, hits.length - 1)];
    order = [p, ...hits.filter((h) => h !== p)];
  } else {
    const fresh = hits.filter((h) => !used.has(h.provider + h.id));
    const pool = fresh.length ? fresh : hits;
    const longEnough = pool.filter((h) => h.duration >= seconds);
    order = [...longEnough, ...pool.filter((h) => !longEnough.includes(h)).sort((a, b) => b.duration - a.duration)];
  }
  for (const hit of order.slice(0, 3)) {
    try {
      const raw = await downloadFootage(hit);
      const clip = await normalizeClip(raw, seconds, dims.w, dims.h, config.fps);
      used.add(hit.provider + hit.id);
      return { clip, credit: credit(hit) };
    } catch (e) {
      log(`footage ${hit.provider}:${hit.id} unusable: ${(e as Error).message}`);
    }
  }
  return { clip: null, credit: null };
}

export async function runPipeline(job: Job, store: JobStore, log: Log): Promise<void> {
  const spec = job.spec;
  const preset = loadPresets().get(spec.preset);
  if (!preset) throw new Error(`Preset "${spec.preset}" not found in presets folder`);
  const dims: Dims = spec.aspect === "9:16" ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  const fps = config.fps;
  const n = spec.scenes.length;
  const force = new Set(job.forceScenes ?? []);
  const used = new Set<string>();
  const scenes: Record<string, SceneState> = {};
  const srv = await startFileServer([config.cacheDir]);
  try {
    for (let i = 0; i < n; i++) {
      const sc = spec.scenes[i];
      const setP = (f: number, stage: string) => store.progress(job, ((i + f) / n) * 0.92, `scene ${sc.id}: ${stage}`);

      setP(0, "voice");
      const tts = await synthesize(sc.narration, spec.voice ?? config.voice);
      const frames = Math.ceil(Math.max(LEAD_S + tts.duration + TAIL_S, sc.min_seconds ?? 0) * fps);
      const seconds = frames / fps;
      log(`scene ${sc.id}: voice ${tts.duration.toFixed(2)}s${tts.cached ? " (cached)" : ""}, scene ${seconds.toFixed(2)}s`);

      setP(0.15, "captions");
      const cap = await wordTimings(tts, sc.narration, log);
      const words = cap.words.map((w) => ({ ...w, startMs: w.startMs + LEAD_S * 1000, endMs: w.endMs + LEAD_S * 1000 }));

      setP(0.25, "footage");
      const fp = await footageFor(sc, seconds + 0.1, spec.aspect, dims, used, log);

      const props = {
        width: dims.w, height: dims.h, fps, durationInFrames: frames,
        videoUrl: fp.clip ? srv.urlFor(fp.clip) : null,
        words, overlay: sc.overlay, preset, isFirst: i === 0, isLast: i === n - 1,
      };
      // Hash without the URL (its port changes every run) so finished scenes are reused.
      const key = hashOf("scene-v1", { ...props, videoUrl: fp.clip ? path.basename(fp.clip) : null }, tts.key);
      const finalPath = cache.path("scenes", key, ".mp4");
      if (force.has(sc.id)) fs.rmSync(finalPath, { force: true });
      const r = await cache.file(finalPath, async (tmp) => {
        const silent = tmp.replace(/\.mp4$/, ".video.mp4");
        try {
          setP(0.35, "render 0%");
          await renderScene(props, silent, (p) => setP(0.35 + 0.6 * p, `render ${Math.round(p * 100)}%`), log);
          await muxScene(silent, tts.file, seconds, tmp);
        } finally {
          fs.rmSync(silent, { force: true });
        }
      });
      log(`scene ${sc.id}: ${r.hit ? "reused cached render" : "rendered"}`);
      scenes[sc.id] = { id: sc.id, key, duration: seconds, captions: cap.method, footage: fp.credit, file: r.path };
      job.scenes = { ...job.scenes, [sc.id]: scenes[sc.id] };
      store.save(job);
    }
    job.scenes = scenes;

    store.progress(job, 0.94, "assembling");
    const workDir = store.jobDir(job.id);
    const outDir = path.join(config.outputDir, `${slug(spec.title)}-${job.id}`);
    fs.mkdirSync(outDir, { recursive: true });
    const out = path.join(outDir, "video.mp4");
    const joined = path.join(workDir, "joined.mp4");
    await concatScenes(spec.scenes.map((s) => scenes[s.id].file), joined, workDir);

    let musicCredit: string | null = null;
    if (spec.music) {
      const m = findMusic(spec.music.query);
      if (m) {
        await addMusic(joined, m.file, spec.music.volume, out);
        musicCredit = m.credit;
      } else {
        log(`music requested but ${config.musicDir} has no audio files; continuing without music`);
      }
    }
    if (!musicCredit) fs.copyFileSync(joined, out);
    fs.rmSync(joined, { force: true });

    const lines = [`Credits for "${spec.title}"`, "", "Footage:"];
    for (const s of spec.scenes) {
      const c = scenes[s.id].footage;
      lines.push(c
        ? `- Scene ${s.id}: Video by ${c.author} on ${c.provider === "pexels" ? "Pexels" : "Pixabay"} - ${c.pageUrl}${c.authorUrl ? ` (author: ${c.authorUrl})` : ""}`
        : `- Scene ${s.id}: no stock footage (generated background)`);
    }
    lines.push("", "Music:", musicCredit ? `- ${musicCredit}` : "- none", "",
      "Voice: Kokoro-82M text-to-speech (Apache-2.0).",
      "Licenses: Pexels https://www.pexels.com/license/ | Pixabay https://pixabay.com/service/license-summary/");
    fs.writeFileSync(path.join(outDir, "credits.txt"), lines.join("\n") + "\n");

    job.outputPath = out;
    job.status = "done";
    job.error = undefined;
    job.forceScenes = [];
    job.progress = 1;
    job.stage = "done";
    store.save(job);
  } finally {
    await srv.close();
  }
}
