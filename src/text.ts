// Pure helpers (no I/O): sentence splitting, word timing, WAV encoding.
export type Word = { text: string; startMs: number; endMs: number };

/** Split narration into TTS-sized chunks (Kokoro handles ~500 tokens; we stay far below). */
export function splitSentences(text: string, maxLen = 280): string[] {
  const parts = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?;])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (p.length <= maxLen) { out.push(p); continue; }
    let cur = "";
    for (const piece of p.split(/(?<=,)\s+/)) {
      if (cur && (cur + " " + piece).length > maxLen) { out.push(cur); cur = piece; }
      else cur = cur ? cur + " " + piece : piece;
    }
    if (cur) out.push(cur);
  }
  return out;
}

const weight = (w: string) => w.replace(/[^A-Za-z0-9]/g, "").length + 2 + (/[.!?]["')]?$/.test(w) ? 6 : /[,;:]$/.test(w) ? 3 : 0);

/** Fallback when whisper.cpp is unavailable: spread words over the audio by length and punctuation. */
export function estimateWords(text: string, durationMs: number): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((s, w) => s + weight(w), 0) || 1;
  const usable = durationMs * 0.96;
  let t = durationMs * 0.02;
  return words.map((w) => {
    const d = (weight(w) / total) * usable;
    const word = { text: w, startMs: Math.round(t), endMs: Math.round(t + d * 0.9) };
    t += d;
    return word;
  });
}

const norm = (w: string) => Math.max(1, w.replace(/[^A-Za-z0-9]/g, "").length);

/**
 * Keep the script's exact words, but take timing from recognized words.
 * Maps by relative character position, so it tolerates recognition differences ("1990" vs "nineteen ninety").
 */
export function alignToScript(script: string, recognized: Word[], durationMs: number): Word[] {
  const rec = recognized.filter((w) => w.text.trim() && w.endMs >= w.startMs);
  if (!rec.length) return estimateWords(script, durationMs);
  const totalR = rec.reduce((s, w) => s + norm(w.text), 0);
  const pts: [number, number][] = [];
  let c = 0;
  for (const w of rec) {
    pts.push([c / totalR, w.startMs]);
    c += norm(w.text);
    pts.push([c / totalR, w.endMs]);
  }
  const at = (f: number) => {
    if (f <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [f0, t0] = pts[i - 1];
      const [f1, t1] = pts[i];
      if (f <= f1) return f1 === f0 ? t1 : t0 + ((f - f0) / (f1 - f0)) * (t1 - t0);
    }
    return pts[pts.length - 1][1];
  };
  const words = script.split(/\s+/).filter(Boolean);
  const totalS = words.reduce((s, w) => s + norm(w), 0);
  let cs = 0;
  let last = 0;
  return words.map((w) => {
    const start = Math.max(last, Math.round(at(cs / totalS)));
    cs += norm(w);
    const end = Math.max(start + 40, Math.round(at(cs / totalS)));
    last = start;
    return { text: w, startMs: start, endMs: end };
  });
}

/** 16-bit mono PCM WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "video";
