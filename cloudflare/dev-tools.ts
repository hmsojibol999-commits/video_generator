// Token-saving tools: repo_outline (cheap overview), check (typecheck+build+test in one call), ship (merge dev into main when CI passes).
// They do mechanical work inside the Worker so Claude spends its tokens only on thinking and writing code.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ciPassed, shortBranch } from "../src/guard.js";
import { ok, fail, gh, ghJson, rawFile, resolveSha, defRef, EXEC_WORKFLOW, findExecRun, type RepoEnv } from "./repo-tools.js";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SKIP = new Set(["if", "for", "while", "switch", "catch", "return", "function", "else", "do", "try", "with", "await", "super"]);

export function outline(path: string, text: string, max = 150): string {
  const lines = text.split("\n");
  const isMd = /\.mdx?$/i.test(path);
  const isPy = /\.py$/i.test(path);
  const decl = /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|namespace)\s+[A-Za-z_$]/;
  const top = /^(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$]/;
  const method = /^(?: {2}|\t)(?:(?:public|private|protected|static|async|readonly|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\(/;
  const tool = /registerTool\(\s*"/;
  const py = /^\s*(?:async\s+)?(?:def|class)\s+\w+/;
  const md = /^#{1,4}\s/;
  const out: string[] = [];
  let more = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let hit: boolean;
    if (isMd) hit = md.test(l);
    else if (isPy) hit = py.test(l);
    else {
      const m = l.match(method);
      hit = decl.test(l) || top.test(l) || tool.test(l) || (!!m && !SKIP.has(m[1]) && l.trimEnd().endsWith("{"));
    }
    if (!hit) continue;
    if (out.length >= max) { more = true; break; }
    out.push(`${i + 1}: ${l.trim().slice(0, 110)}`);
  }
  return `=== ${path} (${lines.length} lines)\n${out.join("\n")}${more ? "\n…[more]" : ""}`;
}

async function startExec(env: RepoEnv, command: string, ref: string): Promise<string> {
  const jobId = crypto.randomUUID().replaceAll("-", "");
  await gh(env, `/actions/workflows/${EXEC_WORKFLOW}/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      ref: defRef(env),
      inputs: { job_id: jobId, command, ref, setup: "node", commit_message: "", timeout: "15" },
    }),
  });
  return jobId;
}

// null = not finished yet. When finished, returns the trimmed output and removes the temporary release.
async function execResult(env: RepoEnv, jobId: string): Promise<string | null> {
  const run = await findExecRun(env, jobId);
  if (!run || run.status !== "completed") return null;
  const tag = `exec-${jobId}`;
  try {
    const rel = await ghJson<{ id: number; body?: string }>(env, `/releases/tags/${encodeURIComponent(tag)}`);
    await gh(env, `/releases/${rel.id}`, { method: "DELETE" }).catch(() => undefined);
    await gh(env, `/git/refs/tags/${encodeURIComponent(tag)}`, { method: "DELETE" }).catch(() => undefined);
    return rel.body ?? "";
  } catch {
    return `status: ${run.conclusion} (no output published) ${run.html_url}`;
  }
}

function checkScript(steps: string[]): string {
  return [
    "set +e",
    "npm ci --ignore-scripts --no-audit --no-fund --silent || { echo 'FAIL npm ci'; exit 1; }",
    "fail=0",
    `for step in ${steps.join(" ")}; do`,
    '  out=$(npm run "$step" 2>&1); code=$?',
    '  if [ "$code" -eq 0 ]; then echo "PASS $step"; else echo "FAIL $step"; echo "$out" | grep -iE "error|not ok|fail" | head -15; fail=1; fi',
    "done",
    'exit "$fail"',
  ].join("\n");
}

/** Typecheck/build/test on a branch. Shared by the check tool and repo_commit with check:true. */
export async function runCheck(env: RepoEnv, ref: string, steps: string[], waitSeconds: number): Promise<string> {
  const list = ["typecheck", "build", "test"].filter((s) => steps.includes(s) || (s === "build" && steps.includes("test")));
  const jobId = await startExec(env, checkScript(list), ref);
  const deadline = Date.now() + waitSeconds * 1000;
  while (Date.now() < deadline) {
    await sleep(5000);
    const text = await execResult(env, jobId);
    if (text !== null) return text;
  }
  return JSON.stringify({ job_id: jobId, status: "running", hint: "call command_result with this job_id in about 30 s" });
}

export function registerDevTools(server: McpServer, env: RepoEnv): void {
  server.registerTool("repo_outline", {
    description:
      "Cheap overview of files: line numbers of functions, classes, types, exports, tool names and markdown headings. Use it before repo_read so you read only the lines you need.",
    inputSchema: {
      paths: z.array(z.string().min(1).max(300)).min(1).max(10),
      ref: z.string().max(200).optional(),
    },
  }, async ({ paths, ref }) => {
    try {
      const r = defRef(env, ref);
      const parts = await Promise.all(paths.map(async (p) => {
        try { return outline(p, await rawFile(env, p, r)); } catch (e) { return `=== ${p}\n(error: ${e instanceof Error ? e.message : e})`; }
      }));
      return ok(parts.join("\n\n"));
    } catch (e) { return fail(e); }
  });

  server.registerTool("check", {
    description:
      "Run typecheck, build and tests on a branch in ONE call (default dev). Waits up to wait_seconds and returns PASS/FAIL per step with only the first error lines. If it is still running it returns a job_id for command_result.",
    inputSchema: {
      ref: z.string().max(200).default("dev"),
      steps: z.array(z.enum(["typecheck", "build", "test"])).min(1).default(["typecheck", "build", "test"]),
      wait_seconds: z.number().int().min(0).max(120).default(60),
    },
  }, async ({ ref, steps, wait_seconds }) => {
    try { return ok(await runCheck(env, ref, steps, wait_seconds)); } catch (e) { return fail(e); }
  });

  server.registerTool("ship", {
    description:
      "Merge head (default dev) into base (default main) only when CI on head has passed. main auto-deploys to Cloudflare, so use it only for finished, checked work.",
    inputSchema: {
      head: z.string().max(200).default("dev"),
      base: z.string().max(200).optional(),
      require_ci: z.boolean().default(true),
    },
  }, async ({ head, base, require_ci }) => {
    try {
      const target = shortBranch(base || defRef(env));
      const live = target === defRef(env);
      const sha = await resolveSha(env, head);
      if (require_ci || live) {
        const cr = await ghJson<{ check_runs: Array<{ name: string; status: string; conclusion: string | null }> }>(
          env, `/commits/${sha}/check-runs?per_page=50`);
        const runs = cr.check_runs;
        if (!runs.length) return fail(`No CI result yet for ${head} (${sha.slice(0, 7)}). Push to ${head} and wait ~1 min, or run check.`);
        const pending = runs.filter((r) => r.status !== "completed");
        if (pending.length) return ok(`CI still running on ${head}: ${pending.map((r) => r.name).join(", ")}. Try again in ~1 min. Nothing merged.`);
        const bad = runs.filter((r) => !["success", "skipped", "neutral"].includes(r.conclusion ?? ""));
        if (bad.length) return fail(`CI failed on ${head}: ${bad.map((r) => `${r.name}=${r.conclusion}`).join(", ")}. Nothing merged. Run check for details.`);
        if (!ciPassed(runs)) return fail(`The CI job has not passed on ${head} (${sha.slice(0, 7)}). Nothing merged.`);
      }
      const res = await gh(env, "/merges", {
        method: "POST",
        body: JSON.stringify({ base: target, head: sha, commit_message: `Merge ${head} into ${target}` }),
      });
      if (res.status === 204) return ok(`Nothing to merge: ${target} already contains ${head}.`);
      const m = (await res.json()) as { sha: string };
      return ok(`Merged ${head} into ${target}: ${m.sha.slice(0, 7)}${target === defRef(env) ? ". Cloudflare will deploy it; refresh the connector if tools changed." : ""}`);
    } catch (e) { return fail(e); }
  });
}
