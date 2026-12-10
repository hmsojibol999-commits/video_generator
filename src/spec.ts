import { z } from "zod";

const str = (max: number) => z.string().trim().min(1).max(max);
const series = (min: number, max: number) => ({
  title: str(80).optional(),
  labels: z.array(str(24)).min(min).max(max),
  values: z.array(z.number().finite()).min(min).max(max),
  unit: z.string().max(8).optional(),
});

export const OverlaySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none"), data: z.record(z.any()).optional() }),
  z.object({ type: z.literal("title"), data: z.object({ text: str(80), subtitle: str(120).optional() }) }),
  z.object({ type: z.literal("lower_third"), data: z.object({ name: str(50), role: str(70).optional() }) }),
  z.object({ type: z.literal("bullet_list"), data: z.object({ title: str(60).optional(), items: z.array(str(70)).min(1).max(5) }) }),
  z.object({ type: z.literal("bar_chart"), data: z.object(series(1, 8)) }),
  z.object({ type: z.literal("line_chart"), data: z.object(series(2, 24)) }),
]);

export const SceneSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "use letters, digits, _ or - (max 40)"),
  narration: str(1500),
  footage_query: str(100),
  overlay: OverlaySchema.default({ type: "none" }),
  min_seconds: z.number().min(1).max(120).optional(),
  footage_pick: z.number().int().min(0).max(4).optional(),
});

export const SpecSchema = z.object({
  title: str(120),
  preset: z.string().min(1),
  aspect: z.enum(["16:9", "9:16"]),
  voice: z.string().regex(/^[a-z]{2}_[a-z]+$/, "Kokoro voice id like af_heart").optional(),
  music: z.object({ query: str(100), volume: z.number().min(0).max(1) }).nullable().default(null),
  scenes: z.array(SceneSchema).min(1).max(40),
});

export type Spec = z.infer<typeof SpecSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type OverlaySpec = z.infer<typeof OverlaySchema>;

export type ValidationResult = { ok: true; spec: Spec } | { ok: false; error: string };

/** Validate a spec (object or JSON string). Errors are short: at most 5 issues, 400 chars. */
export function validateSpec(input: unknown, presetNames: string[]): ValidationResult {
  let raw = input;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return { ok: false, error: "spec is not valid JSON" }; }
  }
  const r = SpecSchema.safeParse(raw);
  const issues: string[] = [];
  if (!r.success) {
    for (const i of r.error.issues.slice(0, 5)) issues.push(`${i.path.join(".") || "spec"}: ${i.message}`);
  } else {
    const s = r.data;
    if (!presetNames.includes(s.preset)) issues.push(`preset: unknown "${s.preset}", use one of ${presetNames.join(", ")}`);
    const seen = new Set<string>();
    s.scenes.forEach((sc, i) => {
      if (seen.has(sc.id)) issues.push(`scenes.${i}.id: duplicate "${sc.id}"`);
      seen.add(sc.id);
      const o = sc.overlay;
      if ((o.type === "bar_chart" || o.type === "line_chart") && o.data.labels.length !== o.data.values.length)
        issues.push(`scenes.${i}.overlay.data: labels and values need the same length`);
    });
  }
  if (issues.length) return { ok: false, error: issues.slice(0, 5).join("; ").slice(0, 400) };
  return { ok: true, spec: (r as { data: Spec }).data };
}
