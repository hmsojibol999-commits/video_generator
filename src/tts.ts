import fs from "node:fs";
import { config } from "./config.js";
import { cache, hashOf } from "./cache.js";
import { probeDuration } from "./exec.js";
import { encodeWav, splitSentences } from "./text.js";

// kokoro-js API (v1.x): KokoroTTS.from_pretrained(modelId, { dtype, device }) -> tts.generate(text, { voice }) -> RawAudio { audio: Float32Array, sampling_rate }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ttsPromise: Promise<any> | null = null;
export function getTTS() {
  if (!ttsPromise) {
    ttsPromise = (async () => {
      const mod = await import("kokoro-js");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (mod as any).KokoroTTS.from_pretrained(config.ttsModel, { dtype: config.ttsDtype, device: "cpu" });
    })();
    ttsPromise.catch(() => { ttsPromise = null; });
  }
  return ttsPromise;
}

export type TtsResult = { file: string; duration: number; key: string; cached: boolean };

/** Synthesize narration; cached per (text, voice, model, dtype). */
export async function synthesize(text: string, voice: string): Promise<TtsResult> {
  const key = hashOf("tts-v1", text, voice, config.ttsModel, config.ttsDtype);
  const target = cache.path("tts", key, ".wav");
  const r = await cache.file(target, async (tmp) => {
    const tts = await getTTS();
    const parts: Float32Array[] = [];
    let sr = 24000;
    for (const chunk of splitSentences(text)) {
      const audio = await tts.generate(chunk, { voice });
      sr = audio.sampling_rate ?? sr;
      parts.push(audio.audio as Float32Array);
      parts.push(new Float32Array(Math.round(sr * 0.12))); // short pause between sentences
    }
    const total = parts.reduce((s, p) => s + p.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    fs.writeFileSync(tmp, encodeWav(all, sr));
  });
  return { file: r.path, duration: await probeDuration(r.path), key, cached: r.hit };
}
