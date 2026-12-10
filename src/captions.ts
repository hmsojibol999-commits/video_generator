import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { cache, hashOf } from "./cache.js";
import { ffmpeg } from "./exec.js";
import { alignToScript, estimateWords, type Word } from "./text.js";

export function whisperAvailable(): boolean {
  return fs.existsSync(path.join(config.whisperDir, `ggml-${config.whisperModel}.bin`));
}

/** Word timings via whisper.cpp (@remotion/install-whisper-cpp), aligned to the script text. Cached. */
export async function wordTimings(
  tts: { file: string; duration: number; key: string },
  text: string,
  log: (m: string) => void,
): Promise<{ words: Word[]; method: "whisper" | "estimate" }> {
  const useWhisper = whisperAvailable();
  const key = hashOf("cap-v1", tts.key, text, useWhisper ? config.whisperModel : "estimate");
  const target = cache.path("captions", key, ".json");
  return cache.json(target, async () => {
    const ms = tts.duration * 1000;
    if (!useWhisper) return { words: estimateWords(text, ms), method: "estimate" as const };
    const wav16 = cache.path("captions", key + "-16k", ".wav");
    try {
      await ffmpeg(["-i", tts.file, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav16]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mod: any = await import("@remotion/install-whisper-cpp");
      const out = await mod.transcribe({
        inputPath: wav16,
        whisperPath: config.whisperDir,
        whisperCppVersion: config.whisperVersion,
        model: config.whisperModel,
        tokenLevelTimestamps: true,
        printOutput: false,
        language: "en",
      });
      const { captions } = mod.toCaptions({ whisperCppOutput: out });
      const rec: Word[] = (captions as { text: string; startMs: number; endMs: number }[])
        .map((c) => ({ text: String(c.text).trim(), startMs: c.startMs, endMs: c.endMs }))
        .filter((w) => w.text && !/^\[.*\]$/.test(w.text));
      return { words: alignToScript(text, rec, ms), method: "whisper" as const };
    } catch (e) {
      log(`whisper.cpp failed, using estimated caption timing: ${(e as Error).message}`);
      return { words: estimateWords(text, ms), method: "estimate" as const };
    } finally {
      fs.rmSync(wav16, { force: true });
    }
  });
}
