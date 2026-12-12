// Input schema for the render_html tool (used by the Cloudflare Worker).
// Token note: the long lists (sound names, voices) are NOT enums in the schema, because every enum value is sent to the
// model in every chat. They are checked here on the server instead, and the sound names are listed once in list_toolbox.
import { z } from "zod";

export const HTML_VOICES = [
  "en-US-AriaNeural", "en-US-GuyNeural", "en-US-JennyNeural", "en-GB-SoniaNeural", "en-GB-RyanNeural",
  "bn-BD-NabanitaNeural", "bn-BD-PradeepNeural",
] as const;
export const HTML_MAX_BYTES = 500_000;
// GitHub limits workflow_dispatch inputs to 65,535 characters.
export const PAYLOAD_MAX_CHARS = 60_000;

const httpsUrl = z.string().max(1000).regex(/^https:\/\/\S+$/, "must be an https:// URL");
const even = (n: number) => n % 2 === 0;

export const SFX_NAMES = ["whoosh", "swish", "pop", "click", "tick", "ding", "correct", "wrong", "riser", "slide", "strike", "highlight", "reveal",
  "blip", "beep", "double_beep", "lock", "unlock", "toggle", "notify", "success", "error", "swipe", "select", "back", "key", "typing", "camera", "scan", "ping", "sonar", "message",
  "whoosh_fast", "whoosh_long", "swoosh_up", "swoosh_down", "impact", "boom", "sub_drop", "reverse", "stinger", "rise_hit", "transition_hit", "glitch", "static", "tv_off", "power_up", "power_down", "rewind", "fast_forward", "teleport", "record_scratch",
  "alarm", "siren", "warning", "hum", "drone", "laser", "laser_charge", "zap", "beam", "engine", "hyperspace", "launch", "hud_on", "data", "countdown", "flatline", "heartbeat", "boing", "magic", "fill", "counter",
  "wind", "rain", "thunder", "waves", "crackle", "drip", "splash", "bubbles", "bubble",
  "knock", "door_close", "footstep", "footsteps", "stomp", "thud", "clap", "snap", "ticktock", "bell", "gong", "coin", "cash", "sparkle", "chime", "harp", "pluck", "page", "write", "stamp", "crumple", "glass", "explosion",
  "drumroll", "crash", "kick", "snare", "hat", "tom", "applause", "cheer", "air_horn", "buzzer", "whistle", "ball_bounce", "net", "levelup", "fail", "tada", "ding_dong", "swell", "pad", "tension", "riser_long"] as const;
const SFX_SET: ReadonlySet<string> = new Set(SFX_NAMES);
const VOICE_SET: ReadonlySet<string> = new Set(HTML_VOICES);
const voiceName = z.string().refine((v) => VOICE_SET.has(v), { message: `Unknown voice. Use one of: ${HTML_VOICES.join(", ")}` });
const sfxName = z.string().refine((v) => SFX_SET.has(v), { message: "Unknown sound name. All valid names are listed in list_toolbox." });
const rate = z.number().int().min(-50).max(50);

export const HtmlSpecShape = {
  html: z.string().min(1).describe("Complete self-contained HTML. Must define DURATION (seconds) and seek(t)."),
  voiceover: z.array(z.object({
    text: z.string().trim().min(1).max(600),
    start: z.number().min(0).max(600).optional(),
    pause: z.number().min(0).max(30).optional(),
    voice: voiceName.optional(),
    rate: rate.optional(),
    style: z.enum(["hook", "teach", "example", "calm", "cta"]).optional()
      .describe("Emotion for this line. Leave out: the engine picks it from the text."),
  })).max(100).default([])
    .describe("Spoken lines in order. Omit start to begin `pause` seconds (default 0.35) after the previous line."),
  engine: z.enum(["chatterbox", "edge"]).default("chatterbox")
    .describe("chatterbox = natural expressive English voice (slower to render). Non-English lines always use edge."),
  rate: rate.default(0).describe("Speech speed in percent, e.g. -15 for learners"),
  sfx: z.array(z.object({
    at: z.number().min(0).max(600),
    name: sfxName,
    volume: z.number().min(0).max(1).optional(),
  })).max(200).default([]).describe("Sound effects. Valid names: see list_toolbox."),
  draft: z.boolean().default(false).describe("true = quick check only: 30 fps, 1x, fast encode. Never for the final video"),
  preview: z.boolean().default(false).describe("true = only a contact sheet of frames, returned by check_render"),
  preview_times: z.array(z.number().min(0).max(600)).max(9).default([]),
  motion_at: z.number().min(0).max(600).optional().describe("preview only: start second of the motion strip (8 frames, 0.2 s apart). Default: just before the second voice line"),
  voice: voiceName.default("en-US-AriaNeural")
    .describe(`Default en-US-AriaNeural. Use a bn-BD voice for Bangla text. All: ${HTML_VOICES.join(", ")}`),
  width: z.number().int().min(240).max(1920).refine(even, "must be even").default(1920),
  height: z.number().int().min(240).max(1920).refine(even, "must be even").default(1080),
  fps: z.number().int().min(10).max(60).default(60),
  music: z.union([z.enum(["default", "none"]), httpsUrl]).default("default")
    .describe('"default", "none", or an https URL of an mp3/wav/ogg/m4a file'),
  music_volume: z.number().min(0).max(1).default(0.35),
  assets: z.array(z.object({
    name: z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,79}$/, "plain file name only"),
    url: httpsUrl,
    cutout: z.boolean().optional().describe('true: make a plain white background transparent; the name must end in .png'),
  })).max(40).default([]).describe('Files the HTML loads as "assets/<name>"'),
};

export const HtmlSpecSchema = z.object(HtmlSpecShape);
export type HtmlSpec = z.infer<typeof HtmlSpecSchema>;

/** Validate, gzip and base64 the spec so it fits in a workflow_dispatch input. */
export async function packHtmlSpec(input: unknown): Promise<string> {
  const spec = HtmlSpecSchema.parse(input);
  if (new TextEncoder().encode(spec.html).length > HTML_MAX_BYTES) {
    throw new Error(`HTML is too large. Maximum is ${HTML_MAX_BYTES} bytes.`);
  }
  if (spec.assets.some((a) => a.cutout && !a.name.toLowerCase().endsWith('.png'))) {
    throw new Error('A cutout asset name must end in .png');
  }
  if (new Set(spec.assets.map((a) => a.name)).size !== spec.assets.length) {
    throw new Error("Asset names must be unique.");
  }
  const stream = new Blob([JSON.stringify(spec)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const payload = btoa(binary);
  if (payload.length > PAYLOAD_MAX_CHARS) {
    throw new Error(`Compressed request is ${payload.length} characters; GitHub allows about ${PAYLOAD_MAX_CHARS}. Move embedded images or fonts into assets.`);
  }
  return payload;
}
