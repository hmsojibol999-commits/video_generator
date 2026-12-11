import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runDoctor } from "./doctor.js";
import { summarizeError } from "./exec.js";
import { searchFootage } from "./footage.js";
import { store } from "./jobs.js";
import { contactSheet } from "./media.js";
import { loadPresets } from "./presets.js";
import { queue } from "./queue.js";
import { SceneSchema, validateSpec } from "./spec.js";

const ok = (o: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(o) }] });
const fail = (m: string) => ({ isError: true, content: [{ type: "text" as const, text: m.slice(0, 400) }] });
const presetNames = () => [...loadPresets().keys()];

const SPEC_HELP =
  'Spec JSON: {"title":str,"preset":"documentary-dark"|"news-clean"|"minimal-light","aspect":"16:9"|"9:16","music":{"query":str,"volume":0-1}|null,' +
  '"scenes":[{"id":str,"narration":English text,"footage_query":2-4 words,"overlay":{"type":"title"|"lower_third"|"bullet_list"|"bar_chart"|"line_chart"|"none","data":{...}},"min_seconds"?:num,"footage_pick"?:0-4}]}. ' +
  'Overlay data: title{text,subtitle?} lower_third{name,role?} bullet_list{title?,items[<=5]} bar_chart/line_chart{title?,labels[],values[],unit?}. Scene length follows the voice.';

export function registerTools(server: McpServer): void {
  server.registerTool("make_video", {
    description: `Start rendering a documentary video in the background. Returns {job_id,status}. Then poll check_render. ${SPEC_HELP}`,
    inputSchema: { spec: z.any().describe("The video spec object (or JSON string)") },
  }, async ({ spec }) => {
    const v = validateSpec(spec, presetNames());
    if (!v.ok) return fail(`Invalid spec: ${v.error}`);
    const job = store.create(v.spec);
    queue.enqueue(job.id);
    return ok({ job_id: job.id, status: job.status });
  });

  server.registerTool("check_render", {
    description: "Status of a job: {status: queued|running|done|error, progress 0-100, output_path, error_summary}. Renders take minutes; poll every 30-60 s.",
    inputSchema: { job_id: z.string() },
  }, async ({ job_id }) => {
    const j = store.load(job_id);
    if (!j) return fail(`Unknown job_id ${job_id}`);
    return ok({
      status: j.status, progress: Math.round(j.progress * 100), output_path: j.outputPath ?? null,
      error_summary: j.error ?? null, ...(j.status === "error" ? { log_path: store.logPath(j.id) } : {}),
    });
  });

  server.registerTool("rerender_scenes", {
    description: "Re-render only the listed scenes (optionally patched), then re-join. patch maps scene id to changed fields, e.g. {\"s2\":{\"footage_query\":\"city night\"}} or {\"s2\":{\"footage_pick\":1}}. Returns {job_id,status}.",
    inputSchema: {
      job_id: z.string(),
      scene_ids: z.array(z.string()).min(1),
      patch: z.record(SceneSchema.partial().omit({ id: true })).optional(),
    },
  }, async ({ job_id, scene_ids, patch }) => {
    const j = store.load(job_id);
    if (!j) return fail(`Unknown job_id ${job_id}`);
    if (j.status === "queued" || j.status === "running") return fail("Job is still rendering; wait until it is done or error.");
    const ids = new Set(j.spec.scenes.map((s) => s.id));
    const unknown = [...scene_ids, ...Object.keys(patch ?? {})].filter((id) => !ids.has(id));
    if (unknown.length) return fail(`Unknown scene id(s): ${unknown.join(", ")}`);
    const spec = { ...j.spec, scenes: j.spec.scenes.map((s) => (patch?.[s.id] ? { ...s, ...patch[s.id] } : s)) };
    const v = validateSpec(spec, presetNames());
    if (!v.ok) return fail(`Invalid patch: ${v.error}`);
    j.spec = v.spec;
    j.forceScenes = [...new Set([...scene_ids, ...Object.keys(patch ?? {})])];
    j.status = "queued";
    j.progress = 0;
    j.error = undefined;
    store.save(j);
    queue.enqueue(j.id);
    return ok({ job_id: j.id, status: "queued" });
  });

  server.registerTool("preview", {
    description: "One small contact-sheet image (12 frames in a grid, in time order) of a finished video, for a cheap visual check.",
    inputSchema: { job_id: z.string() },
  }, async ({ job_id }) => {
    const j = store.load(job_id);
    if (!j) return fail(`Unknown job_id ${job_id}`);
    if (j.status !== "done" || !j.outputPath || !fs.existsSync(j.outputPath)) return fail(`No finished video yet (status: ${j.status}).`);
    const sheet = path.join(store.jobDir(j.id), "preview.jpg");
    try {
      if (!fs.existsSync(sheet) || fs.statSync(sheet).mtimeMs < fs.statSync(j.outputPath).mtimeMs) {
        await contactSheet(j.outputPath, sheet, j.spec.aspect === "9:16");
      }
    } catch (e) { return fail(`Preview failed: ${summarizeError(e)}`); }
    const order = j.spec.scenes.map((s) => `${s.id}:${(j.scenes[s.id]?.duration ?? 0).toFixed(1)}s`).join(" ");
    return {
      content: [
        { type: "image" as const, data: fs.readFileSync(sheet).toString("base64"), mimeType: "image/jpeg" },
        { type: "text" as const, text: `12 frames, left-to-right, top-to-bottom. Scenes: ${order}` },
      ],
    };
  });

  server.registerTool("search_footage", {
    description: "Optional: preview stock footage for a query. Returns up to 5 [{i,id,duration,thumb_url}]. Use a result's i as footage_pick in a scene with the same footage_query.",
    inputSchema: { query: z.string().min(1).max(100), n: z.number().int().min(1).max(5).default(5), aspect: z.enum(["16:9", "9:16"]).default("16:9") },
  }, async ({ query, aspect }) => {
    try {
      // Always fetch 5 so indexes match what make_video uses for footage_pick.
      const hits = await searchFootage(query, 5, aspect === "9:16" ? "portrait" : "landscape");
      return ok(hits.map((h, i) => ({ i, id: `${h.provider}:${h.id}`, duration: h.duration, thumb_url: h.thumb })));
    } catch (e) { return fail(summarizeError(e)); }
  });

  server.registerTool("list_presets", { description: "Available visual presets (name + one line).", inputSchema: {} }, async () =>
    ok({
      presets: [...loadPresets().values()].map((p) => ({ name: p.name, description: p.description })),
      voices: "af_heart (default), af_bella, af_nicole, am_michael, am_fenrir, bf_emma, bm_george (set spec.voice)",
    }));

  server.registerTool("doctor", {
    description: "Check the setup (FFmpeg, Node, API keys, disk, voice model, whisper) and say exactly what to fix.",
    inputSchema: { deep: z.boolean().default(false).describe("Also load the voice model (slow)") },
  }, async ({ deep }) => {
    const r = await runDoctor(deep);
    return { content: [{ type: "text" as const, text: r.lines.join("\n") }] };
  });
}
