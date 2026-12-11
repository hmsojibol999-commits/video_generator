import fs from "node:fs";
import path from "node:path";
import { cache, hashOf } from "./cache.js";
import { ffmpeg, probeDuration } from "./exec.js";

export const LEAD_S = 0.3; // silence before narration starts in each scene
export const TAIL_S = 0.6; // silence after narration ends

/** Trim or loop a clip to exactly `seconds`, crop to WxH, fixed fps, no audio. Cached. */
export async function normalizeClip(src: string, seconds: number, w: number, h: number, fps: number): Promise<string> {
  const target = cache.path("clips", hashOf("clip-v1", path.basename(src), seconds.toFixed(3), w, h, fps), ".mp4");
  const r = await cache.file(target, (tmp) => ffmpeg([
    "-stream_loop", "-1", "-i", src, "-t", seconds.toFixed(3),
    "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${fps}`,
    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", tmp,
  ]).then(() => undefined));
  return r.path;
}

/** Add narration (delayed by LEAD_S, padded with silence) to a silent scene video. */
export async function muxScene(video: string, wav: string, seconds: number, out: string): Promise<void> {
  const ms = Math.round(LEAD_S * 1000);
  await ffmpeg([
    "-i", video, "-i", wav,
    "-filter_complex", `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${ms}|${ms},apad[a]`,
    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", seconds.toFixed(3), out,
  ]);
}

/** Join scene files (same codec settings) without re-encoding video. */
export async function concatScenes(files: string[], out: string, workDir: string): Promise<void> {
  const list = path.join(workDir, "concat.txt");
  fs.writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n") + "\n");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out]);
}

/** Mix looped background music under the narration with fades. */
export async function addMusic(video: string, music: string, volume: number, out: string): Promise<void> {
  const d = await probeDuration(video);
  const fadeAt = Math.max(0, d - 2.5).toFixed(2);
  await ffmpeg([
    "-i", video, "-stream_loop", "-1", "-i", music,
    "-filter_complex",
    `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${volume.toFixed(3)},afade=t=in:d=1.5,afade=t=out:st=${fadeAt}:d=2.5[m];` +
      `[0:a][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", d.toFixed(3), "-movflags", "+faststart", out,
  ]);
}

/** 12 evenly spaced low-res frames tiled into one JPEG. */
export async function contactSheet(video: string, out: string, portrait: boolean): Promise<void> {
  const d = await probeDuration(video);
  const dir = fs.mkdtempSync(path.join(path.dirname(out), "frames-"));
  try {
    for (let i = 0; i < 12; i++) {
      const t = ((i + 0.5) * d) / 12;
      await ffmpeg(["-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-vf", portrait ? "scale=-2:240" : "scale=240:-2", "-q:v", "4",
        path.join(dir, `f${String(i).padStart(2, "0")}.jpg`)]);
    }
    await ffmpeg(["-i", path.join(dir, "f%02d.jpg"), "-vf", `tile=${portrait ? "6x2" : "4x3"}:padding=4:color=black`, "-frames:v", "1", "-q:v", "5", out]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
