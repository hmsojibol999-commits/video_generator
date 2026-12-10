import { z } from "zod";

const VOICE_RE = /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/;
const ASSET_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(?:png|jpe?g|webp|gif|svg|mp3|wav|ogg|m4a|mp4|webm|woff2?|ttf|otf|css|js|json|txt|csv|xml|vtt|srt)$/i;

const AssetSchema = z.object({
  name: z.string().regex(ASSET_NAME_RE, "use a safe filename with a supported image/audio/video/font extension")
    .refine((name) => !name.includes(".."), "asset filename cannot contain '..'"),
  url: z.string().url().refine((value) => {
    try { return new URL(value).protocol === "https:" && !new URL(value).username && !new URL(value).password; }
    catch { return false; }
  }, "asset URL must be HTTPS and must not include URL credentials"),
}).strict();

export const HtmlRenderRequestInputSchema = z.object({
  html: z.string().min(1).max(500 * 1024),
  voiceover: z.array(z.object({
    start: z.number().finite().min(0).max(600),
    text: z.string().trim().min(1).max(2000),
  }).strict()).max(100).default([]),
  sound_effects: z.array(z.object({
    start: z.number().finite().min(0).max(600),
    asset: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(?:mp3|wav|ogg|m4a)$/i, "sound effect must reference an audio asset filename"),
    volume: z.number().finite().min(0).max(2).default(0.8),
  }).strict()).max(50).default([]),
  voice: z.string().regex(VOICE_RE, "use a Microsoft Neural voice ID, e.g. en-US-AriaNeural or bn-BD-NabanitaNeural")
    .default("en-US-AriaNeural")
    .describe("Microsoft Neural narration voice. Default: English (US) Aria. Other English options: en-US-JennyNeural, en-US-GuyNeural. Optional Bangla: bn-BD-NabanitaNeural or bn-BD-PradeepNeural."),
  width: z.number().int().min(256).max(1920).default(1920).refine((n) => n % 2 === 0, "width must be even"),
  height: z.number().int().min(256).max(1920).default(1080).refine((n) => n % 2 === 0, "height must be even"),
  fps: z.number().int().min(24).max(60).default(30),
  music: z.union([
    z.enum(["default", "none"]),
    z.string().url().refine((value) => {
      try { return new URL(value).protocol === "https:" && !new URL(value).username && !new URL(value).password; }
      catch { return false; }
    }, "music URL must be HTTPS and must not include URL credentials"),
  ]).default("none"),
  assets: z.array(AssetSchema).max(8).default([]),
}).strict();

export const HtmlRenderRequestSchema = HtmlRenderRequestInputSchema.superRefine((value, ctx) => {
  const htmlBytes = new TextEncoder().encode(value.html).byteLength;
  if (htmlBytes > 500 * 1024) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["html"], message: "HTML must be no larger than 500 KiB when UTF-8 encoded" });
  }
  if (value.voiceover.reduce((sum, line) => sum + line.text.length, 0) > 30_000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["voiceover"], message: "Combined voiceover text must be 30,000 characters or less" });
  }
  const names = value.assets.map((asset) => asset.name.toLowerCase());
  if (new Set(names).size !== names.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["assets"], message: "Asset filenames must be unique (case-insensitive)" });
  }
  const audioNames = new Set(value.assets.map((asset) => asset.name.toLowerCase()));
  for (const [index, effect] of value.sound_effects.entries()) {
    if (!audioNames.has(effect.asset.toLowerCase())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sound_effects", index, "asset"], message: `sound effect asset '${effect.asset}' is not present in assets` });
    }
  }
});

export type HtmlRenderRequest = z.infer<typeof HtmlRenderRequestSchema>;

export function validateHtmlRenderRequest(input: unknown):
  | { ok: true; request: HtmlRenderRequest }
  | { ok: false; error: string } {
  const result = HtmlRenderRequestSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues.slice(0, 5)
        .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
        .join("; ").slice(0, 500),
    };
  }
  return { ok: true, request: result.data };
}
