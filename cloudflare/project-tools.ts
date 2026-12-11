// Resumable project progress, stored in the GitHub repo on the claude-state branch (so saving progress never triggers a deploy).
// Any Claude account connected to this MCP server can call project_resume and continue where the previous one stopped.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ok, fail, ghJson, seg, defRef, headSha, type RepoEnv } from "./repo-tools.js";

const STATE_BRANCH = "claude-state";

export const INSTRUCTIONS = [
  "DocuVideo MCP: video tools plus GitHub repo tools for the video_generator repo.",
  "Code work: at the start call project_resume (goal, done/todo, next step, recent commits, CI). For a new big task call project_start with a task list; after each finished step call project_checkpoint (done ids, decision, next).",
  "Work on branch dev, never directly on main. To save tokens use repo_outline and repo_search before repo_read, repo_commit edits for small changes, check for typecheck+build+test in one call, and ship to merge dev into main when CI passes.",
  "Applies to EVERY project and repository (gh_create_repo, gh_* tools included), not only video_generator: when the user starts any multi-step job, first call project_start (goal + ordered tasks, one per verifiable step), and never begin editing before it exists.",
  "Checkpoint rule: call project_checkpoint immediately after EACH finished task or verified step (done ids, one-line decision, next step), before starting the next. Do not batch checkpoints at the end; the agent may run out of tool calls at any time and unsaved work is lost to the next agent.",
  "Recovery rule: if project_resume shows 'Changed since last checkpoint' or auto-log lines after the last checkpoint, the previous agent ran out before saving. Verify those changes first (check, or read the files), then checkpoint them as done or doing before new work. Never redo work that the commits already contain.",
  "Stay lean: give a checkpoint note that names the exact files and the job_id of any run still pending, so the next agent can fetch it with command_result instead of repeating it.",
].join(" ");

type Task = { id: number; title: string; status: "todo" | "doing" | "done" | "blocked"; note?: string };
type State = {
  slug: string; name: string; goal: string; status: "active" | "paused" | "done";
  created: string; updated: string; tasks: Task[]; decisions: string[]; next: string; last_sha?: string; log: string[];
};

function b64enc(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(text: string): string {
  const bin = atob(text.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || `p-${Date.now().toString(36)}`;
}
function pushLog(s: State, text: string): void {
  s.log.push(`${new Date().toISOString().slice(5, 16)} ${text.slice(0, 200)}`);
  if (s.log.length > 40) s.log.splice(0, s.log.length - 40);
}

let branchReady = false;
async function ensureBranch(env: RepoEnv): Promise<void> {
  if (branchReady) return;
  try {
    await headSha(env, STATE_BRANCH);
  } catch {
    const sha = await headSha(env, defRef(env));
    await ghJson(env, "/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/heads/${STATE_BRANCH}`, sha }) });
  }
  branchReady = true;
}

async function readJson<T>(env: RepoEnv, path: string): Promise<{ data: T; sha: string } | null> {
  try {
    const f = await ghJson<{ content: string; sha: string }>(env, `/contents/${seg(path)}?ref=${STATE_BRANCH}`);
    return { data: JSON.parse(b64dec(f.content)) as T, sha: f.sha };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("GitHub 404")) return null;
    throw e;
  }
}

async function writeJson(env: RepoEnv, path: string, data: unknown, sha: string | undefined, message: string): Promise<void> {
  await ensureBranch(env);
  await ghJson(env, `/contents/${seg(path)}`, {
    method: "PUT",
    body: JSON.stringify({ message, content: b64enc(JSON.stringify(data, null, 1)), branch: STATE_BRANCH, ...(sha ? { sha } : {}) }),
  });
}

async function mutate(env: RepoEnv, slug: string, fn: (s: State) => void): Promise<State> {
  for (let attempt = 0; ; attempt++) {
    const cur = await readJson<State>(env, `projects/${slug}.json`);
    if (!cur) throw new Error(`Project "${slug}" not found. Use project_start first.`);
    fn(cur.data);
    cur.data.updated = new Date().toISOString();
    try {
      await writeJson(env, `projects/${slug}.json`, cur.data, cur.sha, `state: ${slug}`);
      return cur.data;
    } catch (e) {
      const conflict = e instanceof Error && /GitHub (409|422)/.test(e.message);
      if (!conflict || attempt >= 2) throw e;
    }
  }
}

async function setActive(env: RepoEnv, slug: string): Promise<void> {
  const cur = await readJson<{ slug: string }>(env, "projects/_active.json");
  await writeJson(env, "projects/_active.json", { slug }, cur?.sha, `active: ${slug}`);
}

/** A finished project is removed so only unfinished work stays in the state branch. */
async function removeProject(env: RepoEnv, slug: string): Promise<void> {
  const active = await readJson<{ slug: string }>(env, "projects/_active.json");
  const paths = [`projects/${slug}.json`, ...(active?.data.slug === slug ? ["projects/_active.json"] : [])];
  for (const path of paths) {
    const cur = await readJson<unknown>(env, path);
    if (!cur) continue;
    await ghJson(env, `/contents/${seg(path)}`, {
      method: "DELETE",
      body: JSON.stringify({ message: `finished: ${slug}`, sha: cur.sha, branch: STATE_BRANCH }),
    });
  }
}

async function resolveSlug(env: RepoEnv, name?: string): Promise<string> {
  if (name) return slugify(name);
  const a = await readJson<{ slug: string }>(env, "projects/_active.json");
  if (a) return a.data.slug;
  let names = "none yet";
  try {
    const list = await ghJson<Array<{ name: string }>>(env, `/contents/projects?ref=${STATE_BRANCH}`);
    names = list.map((f) => f.name.replace(/\.json$/, "")).filter((n) => !n.startsWith("_")).join(", ") || names;
  } catch { /* no projects folder yet */ }
  throw new Error(`No active project. Pass name. Existing projects: ${names}. Or call project_start.`);
}

async function devSha(env: RepoEnv): Promise<string | undefined> {
  try { return await headSha(env, "dev"); } catch { return undefined; }
}

// Called by repo_commit and run_command so progress is recorded even if Claude forgets to checkpoint.
export async function autoLog(env: RepoEnv, text: string): Promise<void> {
  try {
    const a = await readJson<{ slug: string }>(env, "projects/_active.json");
    if (!a) return;
    await mutate(env, a.data.slug, (s) => pushLog(s, `auto: ${text}`));
  } catch { /* never block the real work */ }
}

async function summary(env: RepoEnv, slug: string, commits: number): Promise<string> {
  const cur = await readJson<State>(env, `projects/${slug}.json`);
  if (!cur) throw new Error(`Project "${slug}" not found.`);
  const s = cur.data;
  const done = s.tasks.filter((t) => t.status === "done").length;
  const open = s.tasks.filter((t) => t.status !== "done").map((t) => `  [${t.status}] ${t.id}. ${t.title}${t.note ? ` - ${t.note}` : ""}`);
  const out = [`# ${s.name} [${s.status}] updated ${s.updated.slice(0, 16)}`, `Goal: ${s.goal}`, `Tasks: ${done}/${s.tasks.length} done`, ...open];
  if (s.decisions.length) out.push("Decisions:", ...s.decisions.slice(-10).map((d) => `  - ${d}`));
  out.push(`Next: ${s.next || "(not set)"}`);
  if (s.log.length) out.push("Recent log:", ...s.log.slice(-8).map((l) => `  ${l}`));
  const branch = await headSha(env, "dev").then(() => "dev").catch(() => defRef(env));
  try {
    const list = await ghJson<Array<{ sha: string; commit: { message: string } }>>(env, `/commits?sha=${encodeURIComponent(branch)}&per_page=${commits}`);
    out.push(`Latest commits on ${branch}:`, ...list.map((c) => `  ${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0].slice(0, 90)}`));
    if (s.last_sha && list[0] && !list[0].sha.startsWith(s.last_sha.slice(0, 7))) {
      const cmp = await ghJson<{ ahead_by: number; files?: Array<{ filename: string; status: string }> }>(env, `/compare/${s.last_sha}...${branch}`);
      out.push(`Changed since last checkpoint: ${cmp.ahead_by} commits, ${(cmp.files ?? []).length} files`,
        ...(cmp.files ?? []).slice(0, 15).map((f) => `  ${f.status[0].toUpperCase()} ${f.filename}`));
    } else if (s.last_sha) out.push("No code changes since last checkpoint.");
    if (list[0]) {
      const cr = await ghJson<{ check_runs: Array<{ name: string; status: string; conclusion: string | null }> }>(env, `/commits/${list[0].sha}/check-runs?per_page=20`);
      out.push(`CI on ${branch} head: ${cr.check_runs.map((r) => `${r.name}=${r.conclusion ?? r.status}`).join(", ") || "no runs"}`);
    }
  } catch (e) { out.push(`(live repo check unavailable: ${e instanceof Error ? e.message.slice(0, 120) : e})`); }
  return out.join("\n");
}

export function registerProjectTools(server: McpServer, env: RepoEnv): void {
  server.registerTool("project_start", {
    description: "Start tracking a big task so any Claude account can resume it later. Give a name, the goal in a few sentences, and the task list in order.",
    inputSchema: {
      name: z.string().min(1).max(100),
      goal: z.string().min(1).max(2000),
      tasks: z.array(z.string().min(1).max(200)).min(1).max(40),
    },
  }, async ({ name, goal, tasks }) => {
    try {
      const slug = slugify(name);
      if (await readJson<State>(env, `projects/${slug}.json`)) throw new Error(`Project "${slug}" already exists. Use project_resume.`);
      const now = new Date().toISOString();
      const state: State = {
        slug, name, goal, status: "active", created: now, updated: now,
        tasks: tasks.map((title, i) => ({ id: i + 1, title, status: "todo" as const })),
        decisions: [], next: tasks[0], last_sha: await devSha(env), log: [],
      };
      await writeJson(env, `projects/${slug}.json`, state, undefined, `start: ${slug}`);
      await setActive(env, slug);
      return ok(`Started "${slug}" with ${tasks.length} tasks. It is now the active project.`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("project_checkpoint", {
    description: "Save progress after each finished step: mark task ids done/doing/blocked, add tasks, record a decision (and why), set the next step. Cheap; call it often.",
    inputSchema: {
      name: z.string().max(100).optional().describe("Default: the active project"),
      done: z.array(z.number().int()).optional(),
      doing: z.array(z.number().int()).optional(),
      blocked: z.array(z.number().int()).optional(),
      add_tasks: z.array(z.string().min(1).max(200)).max(20).optional(),
      decision: z.string().max(300).optional(),
      next: z.string().max(300).optional(),
      note: z.string().max(200).optional(),
      status: z.enum(["active", "paused", "done"]).optional(),
    },
  }, async (a) => {
    try {
      const slug = await resolveSlug(env, a.name);
      const sha = await devSha(env);
      const missing: number[] = [];
      const s = await mutate(env, slug, (st) => {
        const set = (ids: number[] | undefined, status: Task["status"]) => {
          for (const id of ids ?? []) {
            const t = st.tasks.find((x) => x.id === id);
            if (t) t.status = status; else missing.push(id);
          }
        };
        set(a.done, "done"); set(a.doing, "doing"); set(a.blocked, "blocked");
        for (const title of a.add_tasks ?? []) st.tasks.push({ id: Math.max(0, ...st.tasks.map((x) => x.id)) + 1, title, status: "todo" });
        if (a.decision) { st.decisions.push(a.decision); if (st.decisions.length > 30) st.decisions.shift(); }
        if (a.next !== undefined) st.next = a.next;
        if (a.status) st.status = a.status;
        if (a.note) pushLog(st, a.note);
        if (sha) st.last_sha = sha;
      });
      if (s.status === "done") {
        await removeProject(env, slug);
        return ok(`Finished ${slug}: state file deleted, only unfinished projects are kept.`);
      }
      if (a.name) await setActive(env, slug).catch(() => undefined);
      const done = s.tasks.filter((t) => t.status === "done").length;
      return ok(`Saved ${slug}: ${done}/${s.tasks.length} done. Next: ${s.next || "(not set)"}${missing.length ? `. Unknown task ids ignored: ${missing.join(",")}` : ""}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("project_resume", {
    description: "Continue a project: shows the goal, open tasks, decisions, next step, recent log, latest commits, files changed since the last checkpoint and CI status. Call it first when asked to continue work.",
    inputSchema: {
      name: z.string().max(100).optional().describe("Default: the active project"),
      commits: z.number().int().min(1).max(15).default(5),
    },
  }, async ({ name, commits }) => {
    try {
      const slug = await resolveSlug(env, name);
      const text = await summary(env, slug, commits);
      if (name) await setActive(env, slug).catch(() => undefined);
      return ok(text);
    } catch (e) { return fail(e); }
  });
}
