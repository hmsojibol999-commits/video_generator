import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { validateSpec } from "../src/spec.js";
import { HTML_VOICES, HtmlSpecShape, packHtmlSpec } from "./htmlspec.js";

interface Env {
  MCP_API_KEY: string;
  GH_TOKEN: string;
  GH_OWNER: string;
  GH_REPO: string;
  GH_WORKFLOW_FILE?: string;
  GH_REF?: string;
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
  assets: Array<{ name: string; browser_download_url: string; size: number }>;
};

const PRESETS = ["documentary-dark", "news-clean", "minimal-light"];
const JOB_ID_RE = /^[a-f0-9]{32}$/;
const SPEC_MAX_BYTES = 32_000;
const API_VERSION = "2022-11-28";
const HTML_WORKFLOW_FILE = "render-html.yml";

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

async function dispatchHtmlRender(env: Env, jobId: string, payload: string): Promise<void> {
  await githubRequest<void>(env, repoPath(env, `/actions/workflows/${HTML_WORKFLOW_FILE}/dispatches`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: env.GH_REF || "main", inputs: { job_id: jobId, payload } }),
  });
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
  try {
    return await findRunIn(env, HTML_WORKFLOW_FILE, jobId);
  } catch (error) {
    if (error instanceof Error && error.message.includes("returned 404")) return null;
    throw error;
  }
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

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "docuvideo-remote", version: "1.2.0" });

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
      "Queue an MP4 render of your own HTML animation on GitHub Actions, with optional voice-over (English by default, Bangla optional: set a bn-BD voice) and music. Returns job_id; then use check_render. The HTML must define a global DURATION (seconds, max 600) and a function seek(t) that draws the frame at time t (no timers or CSS animations that run on their own). The page is loaded at width x height with NO internet access, so inline all CSS and JS and list images, fonts or audio in assets (loaded as assets/<name>). Elements with data-render-hide are hidden. Installed fonts include Noto Sans Bengali. Max 500 KB HTML, about 60,000 characters after compression. Do not include secrets.",
    inputSchema: HtmlSpecShape,
  }, async (args) => {
    try {
      const payload = await packHtmlSpec(args);
      const jobId = crypto.randomUUID().replaceAll("-", "");
      await dispatchHtmlRender(env, jobId, payload);
      return textResult({
        job_id: jobId,
        status: "queued",
        message: "GitHub Actions accepted the render request. Poll check_render after 30-60 seconds.",
      });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not dispatch the HTML render workflow.");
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
        release_url: release.html_url,
        workflow_url: run.html_url,
        note: "On a public repository these links are public. On a private repository, open them while signed into GitHub.",
      });
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : "Could not read the GitHub Actions job status.");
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

    const server = buildServer(env);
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
