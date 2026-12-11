import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config } from "./config.js";

export const PresetSchema = z.object({
  name: z.string(),
  description: z.string(),
  colors: z.object({ background: z.string(), text: z.string(), accent: z.string(), muted: z.string(), panel: z.string(), panelText: z.string() }),
  fonts: z.object({ heading: z.string(), body: z.string() }),
  captions: z.object({
    fontSize: z.number().positive(), color: z.string(), highlight: z.string(), stroke: z.string(),
    background: z.string(), wordsPerPage: z.number().int().min(1).max(12), uppercase: z.boolean(), weight: z.number(),
  }),
  transition: z.object({ type: z.enum(["fade", "dip", "cut"]), frames: z.number().int().min(0).max(60) }),
  grade: z.object({ darken: z.number().min(0).max(1), vignette: z.boolean(), zoom: z.number().min(1).max(1.5) }),
});
export type Preset = z.infer<typeof PresetSchema>;

/** Presets are plain JSON files in /presets. Add a file to add a preset; no code needed. */
export function loadPresets(dir = config.presetsDir): Map<string, Preset> {
  const map = new Map<string, Preset>();
  if (!fs.existsSync(dir)) return map;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    try {
      const p = PresetSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
      map.set(p.name, p);
    } catch (e) {
      console.error(`Skipping invalid preset ${f}: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  return map;
}
