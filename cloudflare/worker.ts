import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { validateSpec } from "../src/spec.js";
import { HTML_VOICES, HtmlSpecShape, packHtmlSpec } from "./htmlspec.js";
import { ImageStore, IMAGE_ID_RE } from "./images.js";
import { TOOLBOX_DOC } from "./toolbox-doc.js";
import { agentPrompt } from "./agent-prompt.js";
import { registerRepoTools, rawFile, applyEdits } from "./repo-tools.js";
import { registerDevTools, runCheck } from "./dev-tools.js";
import { registerAccountTools } from "./account-tools.js";
import { registerProjectTools, autoLog, INSTRUCTIONS } from "./project-tools.js";

export { ImageStore };

interface Env {
  MCP_API_KEY: string;
  GH_TOKEN: string;
  GH_OWNER: string;
  GH_REPO: string;
  GH_WORKFLOW_FILE?: string;
  GH_REF?: string;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<any> };
  IMAGES?: { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string, init?: RequestInit): Promise<Response> } };
}

type GitHubRun = {
  id: number;
  name?: string;
  display_title?: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
};

type GitHubRelease = {
  html_url: string;
  tag_name: string;
  body?: string;
  assets: Array<{ name: string; url: string; browser_download_url: string; size: number }>;
};

const PRESETS = ["documentary-dark", "news-clean", "minimal-light"];
const JOB_ID_RE = /^[a-f0-9]{32}$/;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SPEC_MAX_BYTES = 32_000;
const API_VERSION = "2022-11-28";
const HTML_WORKFLOW_FILE = "render-html.yml";
const HTML_SHARDED_WORKFLOW_FILE = "render-html-sharded.yml";
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

const textResult = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});

const errorResult = (message: string) => ({
  isError: true,
  content: [{ type: "text" as const, text: message.slice(0, 500) }],
});

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length || a.length === 0) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a[i] ^ b[i];
  return result === 0;
}

function repoPath(env: Env, suffix: string): string {
  const owner = encodeURIComponent(env.GH_OWNER);
  const repo = encodeURIComponent(env.GH_REPO);
  return `/repos/${owner}/${repo}${suffix}`;
}

async function githubRequest<T>(env: Env, endpoint: string, init: RequestInit = {}): Promise<T> {
  if (!env.GH_TOKEN || !env.GH_OWNER || !env.GH_REPO) {
    throw new Error("Cloudflare Worker is missing GH_TOKEN, GH_OWNER, or GH_REPO configuration.");
  }
  const response = await fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GH_TOKEN}`,
      "X-GitHub-Api-Version": API_VERSION,
      "User-Agent": "docuvideo-mcp-worker",
      ...(init.headers ?? {}),
    },
  });
  const body = await response.text();
  if (!response.ok) {
    let detail = body;
    try { detail = (JSON.parse(body) as { message?: string }).message ?? body; } catch { /* keep response text */ }
    throw new Error(`GitHub API returned ${response.status}: ${detail.slice(0, 220)}`);
  }
  if (!body) return undefined as T;
  return JSON.parse(body) as T;
}

async function dispatchRender(env: Env, jobId: string, specJson: string): Promise<void> {
  const workflow = encodeURIComponent(env.GH_WORKFLOW_FILE || "render-video.yml");
  const ref = env.GH_REF || "main";
  await githubRequest<void>(env, repoPath(env, `/actions/workflows/${workflow}/dispatches`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ref,
      inputs: { job_id: jobId, spec_json: specJson },
    }),
  });
}

async function dispatchHtmlWorkflow(env: Env, workflowFile: string, jobId: string, payload: string): Promise<void> {
  await githubRequest<void>(env, repoPath(env, `/actions/workflows/${workflowFile}/dispatches`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: env.GH_REF || "main", inputs: { job_id: jobId, payload } }),
  });
}

// Final renders run on the sharded workflow (many runners at once); previews and any
// sharded dispatch failure fall back to the legacy single-runner workflow.
async function dispatchHtmlRender(env: Env, jobId: string, payload: string, preview = false): Promise<void> {
  if (!preview) {
    try {
      await dispatchHtmlWorkflow(env, HTML_SHARDED_WORKFLOW_FILE, jobId, payload);
      return;
    } catch (error) {
      console.warn("sharded dispatch failed, using legacy workflow", error instanceof Error ? error.message : error);
    }
  }
  await dispatchHtmlWorkflow(env, HTML_WORKFLOW_FILE, jobId, payload);
}

async function findRunIn(env: Env, workflowFile: string, jobId: string): Promise<GitHubRun | null> {
  const workflow = encodeURIComponent(workflowFile);
  const response = await githubRequest<{ workflow_runs?: GitHubRun[] }>(
    env,
    repoPath(env, `/actions/workflows/${workflow}/runs?event=workflow_dispatch&per_page=100`),
  );
  const title = `DocuVideo render ${jobId}`;
  return response.workflow_runs?.find((run) => run.display_title === title) ?? null;
}

// A job_id can belong to either workflow (make_video or render_html).
async function findRun(env: Env, jobId: string): Promise<GitHubRun | null> {
  const run = await findRunIn(env, env.GH_WORKFLOW_FILE || "render-video.yml", jobId);
  if (run) return run;
  for (const file of [HTML_SHARDED_WORKFLOW_FILE, HTML_WORKFLOW_FILE]) {
    try {
      const found = await findRunIn(env, file, jobId);
      if (found) return found;
    } catch (error) {
      if (error instanceof Error && error.message.includes("returned 404")) continue;
      throw error;
    }
  }
  return null;
}

async function findRelease(env: Env, jobId: string): Promise<GitHubRelease | null> {
  const tag = encodeURIComponent(`docuvideo-${jobId}`);
  try {
    return await githubRequest<GitHubRelease>(env, repoPath(env, `/releases/tags/${tag}`));
  } catch (error) {
    if (error instanceof Error && error.message.includes("returned 404")) return null;
    throw error;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Download a release asset through the API (also works for private repositories).
async function readAsset(env: Env, apiUrl: string): Promise<Uint8Array> {
  const first = await fetch(apiUrl, {
    redirect: "manual",
    headers: {
      Accept: "application/octet-stream",
      Authorization: `Bearer ${env.GH_TOKEN}`,
      "X-GitHub-Api-Version": API_VERSION,
      "User-Agent": "docuvideo-mcp-worker",
    },
  });
  const location = first.headers.get("location");
  // Follow the redirect without the token.
  const response = location ? await fetch(location) : first;
  if (!response.ok) throw new Error(`Could not download the preview (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

function buildServer(env: Env, origin: string): McpServer {
  const server = new McpServer({ name: "docuvideo-remote", version: "1.6.0" }, { instructions: INSTRUCTIONS });

  server.registerTool("make_video", {
    description:
      "Queue a documentary-style MP4 render on GitHub Actions. Returns job_id immediately; use check_render(job_id) every 30-60 seconds until done or error. The JSON spec uses title, preset, aspect, optional music, and scenes with narration, footage_query, and overlay. Available presets: documentary-dark, news-clean, minimal-light. Maximum spec size is 32 KB. Do not include private secrets in the spec.",
    inputSchema: { spec: z.any().describe("The complete video specification object or JSON string") },
  }, async ({ spec }) => {
    try {
      const validated = validateSpec(spec, PRESETS);
      if (!validated.ok) return errorResult(`Invalid video spec: ${validated.error}`);
      const specJson = JSON.stringify(validated.spec);
      if (new TextEncoder().encode(specJson).length > SPEC_MAX_BYTES) {
        return errorResult(`Video spec is too large. Maximum supported size is ${SPEC_MAX_BYTES} bytes.`);
      }
      const jobId = crypto.randomUUID().replaceAll("-", "");
      await dispatchRender(env, jobId, specJson);
      return textResult({
        job_id: jobId,
        status: "queued",
        message: "GitHub Actions accepted the render request. Poll check_render after 30-60 seconds.",
      });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not dispatch the render workflow.");
    }
  });

  server.registerTool("render_html", {
    description:
      "Render your own HTML animation to MP4 on GitHub Actions with synced voice-over (English default, Bangla optional), sound effects and music. Call list_toolbox first for the page contract and helpers. Use preview:true to check frames before the final render. The page has no internet access; pass files in assets. Max 500 KB. No secrets. Prefer html_path (a file already in the repo) over resending html. Returns job_id; then use wait_render.",
    inputSchema: {
      ...HtmlSpecShape,
      html: z.string().optional().describe("Complete self-contained HTML. Must define DURATION (seconds) and seek(t). Give html OR html_path."),
      html_path: z.string().max(300).optional().describe("Render an HTML file already in the repo; saves tokens because the HTML is not resent. Branch: ref, default dev."),
      ref: z.string().max(200).optional().describe("Branch for html_path. Default dev."),
      edits: z.array(z.object({ old: z.string().min(1), new: z.string(), all: z.boolean().optional() })).max(50).optional()
        .describe("Optional find/replace applied to html_path in memory before rendering (not committed). Save with repo_commit edits."),
    },
  }, async (input) => {
    try {
      const { html_path, ref, edits, ...rest } = input;
      let html = rest.html;
      if (html_path) {
        let text = await rawFile(env, html_path.replace(/^\/+/, ""), ref || "dev");
        if (edits?.length) text = applyEdits(html_path, text, edits);
        html = text;
      } else if (edits?.length) {
        throw new Error("edits need html_path.");
      }
      if (!html) throw new Error("Give html or html_path.");
      const args = { ...rest, html };
      const payload = await packHtmlSpec(args);
      const jobId = crypto.randomUUID().replaceAll("-", "");
      await dispatchHtmlRender(env, jobId, payload, args.preview === true);
      return textResult({
        job_id: jobId,
        status: "queued",
        message: "GitHub Actions accepted the render request. Poll check_render after 30-60 seconds.",
      });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not dispatch the HTML render workflow.");
    }
  });

  server.registerTool("list_toolbox", {
    description: "How to write HTML for render_html: voice timings, motion helpers, sound effects, images. Read once before writing a video.",
    inputSchema: {},
  }, async () => ({ content: [{ type: "text" as const, text: TOOLBOX_DOC }] }));

  server.registerTool("get_html_prompt", {
    description: "Returns a ready prompt. Give it to any AI agent (ChatGPT, Gemini, another Claude); it will write the HTML page for render_html and show it in one code block with a Copy button (no download).",
    inputSchema: { topic: z.string().max(4000).optional(), language: z.string().max(40).optional() },
  }, async ({ topic, language }) => textResult(agentPrompt(topic, language)));

  server.registerPrompt("html_video", {
    title: "Write HTML for a DocuVideo video",
    description: "Rules and toolbox for any AI agent to write the render_html page. Output is one copyable code block.",
    argsSchema: { topic: z.string().optional(), language: z.string().optional() },
  }, ({ topic, language }) => ({
    messages: [{ role: "user" as const, content: { type: "text" as const, text: agentPrompt(topic, language) } }],
  }));

  server.registerTool("make_image", {
    description:
      "Create a square AI picture (Cloudflare Workers AI) for a video. Returns the picture so you can check it, plus an https url to pass in render_html assets. Kept for 7 days. Describe subject, style and background in English; ask for no text. For a cut-out, add 'isolated on a pure white background, no shadow' and pass the asset with cutout:true and a .png name.",
    inputSchema: {
      prompt: z.string().min(3).max(1500),
      steps: z.number().int().min(1).max(8).default(6),
      preview: z.boolean().default(true).describe("false = return only the url, no picture (saves tokens when you trust the prompt)"),
    },
  }, async ({ prompt, steps, preview }) => {
    try {
      if (!env.AI || !env.IMAGES) return errorResult("The Worker has no AI or IMAGES binding. Check wrangler.jsonc and redeploy.");
      const result = await env.AI.run(IMAGE_MODEL, { prompt, steps });
      if (!result?.image) return errorResult("The image model returned no image.");
      const bytes = Uint8Array.from(atob(result.image), (c) => c.charCodeAt(0));
      const id = crypto.randomUUID().replaceAll("-", "");
      const saved = await env.IMAGES.get(env.IMAGES.idFromName(id))
        .fetch("https://store/img", { method: "PUT", body: bytes });
      if (!saved.ok) return errorResult("Could not store the image.");
      return {
        content: [
          ...(preview ? [{ type: "image" as const, data: result.image as string, mimeType: "image/jpeg" }] : []),
          { type: "text" as const, text: JSON.stringify({ url: `${origin}/img/${id}.jpg` }) },
        ],
      };
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not create the image.");
    }
  });

  server.registerTool("check_render", {
    description:
      "Check a GitHub Actions render job. Returns queued/in_progress or, when complete, done with video_url and credits_url. On failure, returns error_summary and workflow_url. Poll every 30-60 seconds; do not call continuously.",
    inputSchema: { job_id: z.string().regex(JOB_ID_RE, "job_id must come from make_video or render_html") },
  }, async ({ job_id }) => {
    try {
      const run = await findRun(env, job_id);
      if (!run) {
        return textResult({ job_id, status: "queued", message: "The workflow run is not visible in GitHub yet. Retry in 30-60 seconds." });
      }
      if (run.status !== "completed") {
        return textResult({
          job_id,
          status: run.status === "in_progress" ? "running" : "queued",
          workflow_url: run.html_url,
          created_at: run.created_at,
        });
      }
      if (run.conclusion !== "success") {
        return textResult({
          job_id,
          status: "error",
          error_summary: `GitHub Actions concluded: ${run.conclusion ?? "unknown"}. Open workflow_url for the full logs.`,
          workflow_url: run.html_url,
        });
      }
      const release = await findRelease(env, job_id);
      if (!release) {
        return textResult({
          job_id,
          status: "finalizing",
          workflow_url: run.html_url,
          message: "The render completed; GitHub is still publishing the release assets. Retry shortly.",
        });
      }
      const sheet = release.assets.find((asset) => asset.name === "preview.jpg");
      if (sheet) {
        const motion = release.assets.find((asset) => asset.name === "motion.jpg");
        return {
          content: [
            { type: "image" as const, data: toBase64(await readAsset(env, sheet.url)), mimeType: "image/jpeg" },
            ...(motion ? [{ type: "image" as const, data: toBase64(await readAsset(env, motion.url)), mimeType: "image/jpeg" }] : []),
            { type: "text" as const, text: JSON.stringify({ job_id, status: "done", preview: true, report: release.body?.slice(0, 2000) }) },
          ],
        };
      }
      const video = release.assets.find((asset) => asset.name === "video.mp4");
      const credits = release.assets.find((asset) => asset.name === "credits.txt");
      if (!video) {
        return textResult({
          job_id,
          status: "error",
          error_summary: "The workflow succeeded but the Release does not contain video.mp4.",
          release_url: release.html_url,
          workflow_url: run.html_url,
        });
      }
      return textResult({
        job_id,
        status: "done",
        video_url: video.browser_download_url,
        video_bytes: video.size,
        credits_url: credits?.browser_download_url ?? null,
        report: release.body?.slice(0, 800),
        release_url: release.html_url,
        workflow_url: run.html_url,
        note: "On a public repository these links are public. On a private repository, open them while signed into GitHub.",
      });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not read the GitHub Actions job status.");
    }
  });

  server.registerTool("wait_render", {
    description:
      "Wait on the server (up to ~55 s) for a render job and return one compact status: running, error, preview_ready, or done with video_url. If still running, call wait_render again instead of polling check_render. For preview_ready call check_render once to see the images.",
    inputSchema: {
      job_id: z.string().regex(JOB_ID_RE, "job_id must come from make_video or render_html"),
      seconds: z.number().int().min(5).max(55).default(55),
    },
  }, async ({ job_id, seconds }) => {
    try {
      const until = Date.now() + seconds * 1000;
      let run = await findRun(env, job_id);
      while ((!run || run.status !== "completed") && Date.now() + 6000 < until) {
        await sleep(5000);
        run = await findRun(env, job_id);
      }
      if (!run) return textResult({ job_id, status: "queued" });
      if (run.status !== "completed") {
        return textResult({ job_id, status: run.status === "in_progress" ? "running" : "queued", workflow_url: run.html_url });
      }
      if (run.conclusion !== "success") {
        return textResult({ job_id, status: "error", conclusion: run.conclusion ?? "unknown", workflow_url: run.html_url });
      }
      let release = await findRelease(env, job_id);
      for (let i = 0; !release && i < 3; i++) {
        await sleep(3000);
        release = await findRelease(env, job_id);
      }
      if (!release) return textResult({ job_id, status: "finalizing" });
      if (release.assets.some((a) => a.name === "preview.jpg")) {
        return textResult({ job_id, status: "preview_ready", note: "Call check_render once to see the images." });
      }
      const video = release.assets.find((a) => a.name === "video.mp4");
      if (!video) return textResult({ job_id, status: "error", conclusion: "no video.mp4 in release", release_url: release.html_url });
      return textResult({ job_id, status: "done", video_url: video.browser_download_url, video_bytes: video.size, report: release.body?.slice(0, 400) });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not wait for the render job.");
    }
  });

  server.registerTool("list_presets", {
    description: "List the three supported video visual presets and supported default aspect ratios.",
    inputSchema: {},
  }, async () => textResult({
    presets: PRESETS,
    aspects: ["16:9", "9:16"],
    voices: ["af_heart", "af_bella", "af_nicole", "am_michael", "am_fenrir", "bf_emma", "bm_george"],
    html_voices: HTML_VOICES,
  }));

  registerRepoTools(server, env, (text) => autoLog(env, text), (branch) => runCheck(env, branch, ["typecheck", "build", "test"], 90));
  registerDevTools(server, env);
  registerProjectTools(server, env);
  registerAccountTools(server, env);

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/healthz" && request.method === "GET") {
      return Response.json({ ok: true, service: "docuvideo-mcp", transport: "streamable-http" });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, x-api-key, mcp-session-id, mcp-protocol-version",
        },
      });
    }
    // AI images for the render runner. The random 32-character id is the only access control.
    const image = url.pathname.match(/^\/img\/([a-f0-9]+)\.jpg$/);
    if (image && request.method === "GET" && env.IMAGES && IMAGE_ID_RE.test(image[1])) {
      return env.IMAGES.get(env.IMAGES.idFromName(image[1])).fetch("https://store/img");
    }
    // Claude custom connectors cannot send custom headers, so the key goes in the URL:
    //   https://<worker>/mcp?key=YOUR_KEY   (or header x-api-key for other clients)
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    if (!env.MCP_API_KEY) return new Response("Worker secret MCP_API_KEY is not configured", { status: 503 });
    const supplied = url.searchParams.get("key") ?? request.headers.get("x-api-key") ?? "";
    // 404 (not 401) on a bad key: a 401 makes Claude start an OAuth sign-in, which this server does not offer.
    if (!constantTimeEqual(supplied, env.MCP_API_KEY)) return new Response("Not found", { status: 404 });
    if (!env.GH_TOKEN || !env.GH_OWNER || !env.GH_REPO) {
      return new Response("GitHub integration is not configured", { status: 503 });
    }

    const server = buildServer(env, url.origin);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } catch (error) {
      await server.close().catch(() => undefined);
      return new Response(error instanceof Error ? error.message : "MCP request failed", { status: 500 });
    }
  },
};
