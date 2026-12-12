// GitHub repository tools for the DocuVideo MCP Worker.
// Lets Claude read, search, edit, commit, branch, run commands and read logs
// in this repository. Designed for low token use: partial reads, small edits,
// one commit for many files, trimmed outputs.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { WORK_BRANCH, assertWritable, shortBranch } from "../src/guard.js";

export interface RepoEnv {
  GH_TOKEN: string;
  GH_OWNER: string;
  GH_REPO: string;
  GH_REF?: string;
}

const API = "https://api.github.com";
const API_VERSION = "2022-11-28";
export const EXEC_WORKFLOW = "claude-exec.yml";
const JOB_ID_RE = /^[a-f0-9]{32}$/;
const MAX_OUT = 60_000;

export const ok = (text: string) => ({ content: [{ type: "text" as const, text: cut(text) }] });
export const fail = (error: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: (error instanceof Error ? error.message : String(error)).slice(0, 800) }],
});
function cut(text: string, max = MAX_OUT): string {
  return text.length > max ? `${text.slice(0, max)}\n…[cut ${text.length - max} chars]` : text;
}

export function seg(path: string): string {
  return path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
}

function headers(env: RepoEnv, accept = "application/vnd.github+json"): Record<string, string> {
  return {
    Accept: accept,
    Authorization: `Bearer ${env.GH_TOKEN}`,
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": "docuvideo-mcp-worker",
  };
}

export async function gh(env: RepoEnv, endpoint: string, init: RequestInit = {}, accept?: string): Promise<Response> {
  const response = await fetch(`${API}/repos/${encodeURIComponent(env.GH_OWNER)}/${encodeURIComponent(env.GH_REPO)}${endpoint}`, {
    ...init,
    headers: { ...headers(env, accept), ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (!response.ok) {
    const body = await response.text();
    let detail = body;
    try { detail = (JSON.parse(body) as { message?: string }).message ?? body; } catch { /* keep text */ }
    throw new Error(`GitHub ${response.status} on ${endpoint.split("?")[0]}: ${detail.slice(0, 300)}`);
  }
  return response;
}

export async function ghJson<T>(env: RepoEnv, endpoint: string, init: RequestInit = {}): Promise<T> {
  const text = await (await gh(env, endpoint, init)).text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function rawFile(env: RepoEnv, path: string, ref: string): Promise<string> {
  return (await gh(env, `/contents/${seg(path)}?ref=${encodeURIComponent(ref)}`, {}, "application/vnd.github.raw")).text();
}

export const defRef = (env: RepoEnv, ref?: string) => ref || env.GH_REF || "main";

export async function headSha(env: RepoEnv, branch: string): Promise<string> {
  const ref = await ghJson<{ object: { sha: string } }>(env, `/git/ref/heads/${seg(branch)}`);
  return ref.object.sha;
}

export async function resolveSha(env: RepoEnv, ref: string): Promise<string> {
  return (await ghJson<{ sha: string }>(env, `/commits/${encodeURIComponent(ref)}`)).sha;
}

function globToRegex(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end > i) { re += `(?:${glob.slice(i + 1, end).split(",").map(escapeRe).join("|")})`; i = end; } else re += "\\{";
    } else re += escapeRe(c);
  }
  return new RegExp(`^${re}$`);
}
function escapeRe(s: string): string { return s.replace(/[.+^${}()|[\]\\*?]/g, "\\$&"); }

function pathFilter(prefix?: string, glob?: string): (p: string) => boolean {
  const pre = (prefix ?? "").replace(/^\/+|\/+$/g, "");
  const g = glob ? globToRegex(glob.includes("/") ? glob : `**/${glob}`) : null;
  return (p) => (!pre || p === pre || p.startsWith(`${pre}/`)) && (!g || g.test(p));
}

// Whole repository in two requests: tarball (gzip) parsed in memory.
async function repoFiles(env: RepoEnv, ref: string): Promise<Array<{ path: string; data: Uint8Array }>> {
  const response = await fetch(`${API}/repos/${encodeURIComponent(env.GH_OWNER)}/${encodeURIComponent(env.GH_REPO)}/tarball/${encodeURIComponent(ref)}`, {
    headers: headers(env),
  });
  if (!response.ok || !response.body) throw new Error(`Could not download the repository archive (${response.status}).`);
  const tar = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  if (tar.length > 80_000_000) throw new Error("Repository archive is too large to search in the Worker.");
  const dec = new TextDecoder();
  const str = (a: number, b: number) => dec.decode(tar.subarray(a, b)).replace(/\0.*$/s, "");
  const files: Array<{ path: string; data: Uint8Array }> = [];
  let off = 0;
  let paxPath: string | null = null;
  while (off + 512 <= tar.length) {
    const name = str(off, off + 100);
    if (!name) break;
    const size = parseInt(str(off + 124, off + 136).trim() || "0", 8);
    const type = String.fromCharCode(tar[off + 156] || 48);
    const prefix = str(off + 345, off + 500);
    const body = tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      const m = dec.decode(body).match(/\d+ path=([^\n]*)\n/);
      paxPath = m ? m[1] : null;
      continue;
    }
    if (type === "g") continue;
    const full = paxPath ?? (prefix ? `${prefix}/${name}` : name);
    paxPath = null;
    if (type !== "0") continue;
    const rel = full.split("/").slice(1).join("/");
    if (rel) files.push({ path: rel, data: body });
  }
  return files;
}

export type Change = {
  path: string;
  content?: string;
  base64?: string;
  edits?: Array<{ old: string; new: string; all?: boolean }>;
  delete?: boolean;
  rename_to?: string;
  executable?: boolean;
};

export function applyEdits(path: string, text: string, edits: NonNullable<Change["edits"]>): string {
  for (const [i, e] of edits.entries()) {
    const count = e.old ? text.split(e.old).length - 1 : 0;
    if (count === 0) {
      const probe = e.old.split("\n").find((l) => l.trim().length > 3)?.trim().slice(0, 40) ?? "";
      const near = probe
        ? text.split("\n").map((l, n) => [n + 1, l] as const).filter(([, l]) => l.includes(probe)).slice(0, 3)
            .map(([n, l]) => `  ${n}: ${l.slice(0, 160)}`).join("\n")
        : "";
      throw new Error(`${path} edit ${i + 1}: old text not found.${near ? `\nLines with "${probe}":\n${near}` : ""}`);
    }
    if (count > 1 && !e.all) throw new Error(`${path} edit ${i + 1}: old text found ${count} times; add context or set all:true.`);
    text = e.all ? text.split(e.old).join(e.new) : text.replace(e.old, () => e.new);
  }
  return text;
}

function patchSummary(files: Array<{ filename: string; status: string; additions: number; deletions: number; patch?: string }>, maxChars: number, withPatch: boolean): string {
  const lines = files.map((f) => `${f.status[0].toUpperCase()} ${f.filename} +${f.additions}/-${f.deletions}`);
  if (!withPatch) return lines.join("\n");
  let budget = maxChars;
  const parts: string[] = [lines.join("\n")];
  for (const f of files) {
    if (!f.patch || budget <= 0) continue;
    const p = f.patch.length > budget ? `${f.patch.slice(0, budget)}\n…[patch cut]` : f.patch;
    budget -= p.length;
    parts.push(`--- ${f.filename}\n${p}`);
  }
  return parts.join("\n\n");
}

type Run = { id: number; name?: string; display_title?: string; status: string; conclusion: string | null; html_url: string; created_at: string; head_branch?: string };

export async function findExecRun(env: RepoEnv, jobId: string): Promise<Run | null> {
  const data = await ghJson<{ workflow_runs?: Run[] }>(env, `/actions/workflows/${EXEC_WORKFLOW}/runs?event=workflow_dispatch&per_page=50`);
  return data.workflow_runs?.find((r) => r.display_title === `Claude exec ${jobId}`) ?? null;
}

async function jobLogs(env: RepoEnv, runId: number, lines: number): Promise<string> {
  const { jobs } = await ghJson<{ jobs: Array<{ id: number; name: string; status: string; conclusion: string | null; steps?: Array<{ name: string; conclusion: string | null }> }> }>(
    env, `/actions/runs/${runId}/jobs?per_page=30`);
  const failed = jobs.filter((j) => j.conclusion === "failure");
  const pick = failed.length ? failed : jobs.slice(-1);
  const out: string[] = [];
  for (const job of pick.slice(0, 2)) {
    const badStep = job.steps?.find((s) => s.conclusion === "failure")?.name;
    out.push(`## job "${job.name}" ${job.status}/${job.conclusion ?? "-"}${badStep ? ` — failed step: ${badStep}` : ""}`);
    try {
      const text = await (await gh(env, `/actions/jobs/${job.id}/logs`, {}, "application/vnd.github+json")).text();
      const all = text.split("\n").map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, "")).filter((l) => l.trim());
      const errs = all.filter((l) => /(error|fail|exception|traceback|ERR!|cannot|not found|denied)/i.test(l) && !/^##\[group\]/.test(l));
      if (errs.length) out.push("# error lines", ...errs.slice(-30).map((l) => l.slice(0, 300)));
      out.push(`# last ${lines} lines`, ...all.slice(-lines).map((l) => l.slice(0, 300)));
    } catch (e) {
      out.push(`(logs unavailable: ${e instanceof Error ? e.message : e})`);
    }
  }
  return out.join("\n");
}

export function registerRepoTools(server: McpServer, env: RepoEnv, onEvent?: (text: string) => Promise<void>, afterCommit?: (branch: string) => Promise<string>): void {
  const where = `${env.GH_OWNER}/${env.GH_REPO}`;

  server.registerTool("repo_tree", {
    description: `List files in ${where} (path + size). Filter with path (folder) and glob (e.g. "*.ts", "src/**/*.tsx").`,
    inputSchema: {
      path: z.string().max(300).optional(),
      glob: z.string().max(200).optional(),
      ref: z.string().max(200).optional().describe("Branch, tag or sha. Default main."),
      limit: z.number().int().min(1).max(2000).default(400),
    },
  }, async ({ path, glob, ref, limit }) => {
    try {
      const data = await ghJson<{ tree: Array<{ path: string; type: string; size?: number }>; truncated: boolean }>(
        env, `/git/trees/${encodeURIComponent(defRef(env, ref))}?recursive=1`);
      const keep = pathFilter(path, glob);
      const files = data.tree.filter((t) => t.type === "blob" && keep(t.path));
      const shown = files.slice(0, limit).map((t) => `${t.path} ${t.size ?? 0}`);
      return ok(`${files.length} files${files.length > limit ? ` (showing ${limit})` : ""}\n${shown.join("\n")}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("repo_read", {
    description: "Read up to 10 files (or line ranges) in one call. Use start/end to read only the part you need. Set numbers:true to prefix line numbers.",
    inputSchema: {
      files: z.array(z.object({
        path: z.string().min(1).max(300),
        start: z.number().int().min(1).optional(),
        end: z.number().int().min(1).optional(),
      })).min(1).max(10),
      ref: z.string().max(200).optional(),
      numbers: z.boolean().default(false),
    },
  }, async ({ files, ref, numbers }) => {
    try {
      const r = defRef(env, ref);
      const texts = await Promise.all(files.map(async (f) => {
        try {
          const text = await rawFile(env, f.path, r);
          const all = text.split("\n");
          const s = f.start ?? 1;
          const e = Math.min(f.end ?? all.length, all.length);
          const body = all.slice(s - 1, e).map((l, i) => (numbers ? `${s + i}\t${l}` : l)).join("\n");
          const range = f.start || f.end ? ` lines ${s}-${e} of ${all.length}` : ` (${all.length} lines)`;
          return `=== ${f.path}${range}\n${body}`;
        } catch (err) {
          return `=== ${f.path}\n(error: ${err instanceof Error ? err.message : err})`;
        }
      }));
      return ok(texts.join("\n\n"));
    } catch (e) { return fail(e); }
  });

  server.registerTool("repo_search", {
    description: "Search the whole repository in one call (like grep). Returns path:line: text. Narrow with path/glob.",
    inputSchema: {
      pattern: z.string().min(1).max(500).describe("JavaScript regex, or plain text with fixed:true"),
      fixed: z.boolean().default(false),
      ignore_case: z.boolean().default(false),
      path: z.string().max(300).optional(),
      glob: z.string().max(200).optional(),
      context: z.number().int().min(0).max(5).default(0),
      max_results: z.number().int().min(1).max(300).default(60),
      ref: z.string().max(200).optional(),
      files_only: z.boolean().default(false).describe("Only list matching file paths"),
    },
  }, async ({ pattern, fixed, ignore_case, path, glob, context, max_results, ref, files_only }) => {
    try {
      const re = new RegExp(fixed ? escapeRe(pattern) : pattern, ignore_case ? "i" : "");
      const keep = pathFilter(path, glob);
      const dec = new TextDecoder();
      const out: string[] = [];
      let hits = 0, scanned = 0, matchedFiles = 0;
      for (const f of await repoFiles(env, defRef(env, ref))) {
        if (!keep(f.path) || f.data.length > 1_000_000 || f.data.includes(0)) continue;
        scanned++;
        const lines = dec.decode(f.data).split("\n");
        let fileHit = false;
        for (let i = 0; i < lines.length && hits < max_results; i++) {
          if (!re.test(lines[i])) continue;
          hits++;
          if (!fileHit) { matchedFiles++; fileHit = true; if (files_only) { out.push(f.path); break; } }
          if (context) {
            for (let j = Math.max(0, i - context); j <= Math.min(lines.length - 1, i + context); j++) {
              out.push(`${f.path}:${j + 1}${j === i ? ":" : "-"} ${lines[j].slice(0, 220)}`);
            }
            out.push("--");
          } else out.push(`${f.path}:${i + 1}: ${lines[i].trim().slice(0, 220)}`);
        }
        if (hits >= max_results) break;
      }
      return ok(`${hits} hits in ${matchedFiles} files (${scanned} scanned)${hits >= max_results ? ", limit reached" : ""}\n${out.join("\n")}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("repo_commit", {
    description:
      "Change files and commit them in ONE commit. Per file use exactly one of: content (full text), edits (find/replace: old must match once, or all:true), base64 (binary), delete:true, rename_to. Prefer edits for small changes. Fails safely (nothing committed) if any edit does not match.",
    inputSchema: {
      message: z.string().min(1).max(500),
      branch: z.string().max(200).optional().describe("Default dev. main is locked."),
      create_branch_from: z.string().max(200).optional().describe("Create branch from this ref first if it does not exist"),
      changes: z.array(z.object({
        path: z.string().min(1).max(300),
        content: z.string().optional(),
        base64: z.string().optional(),
        edits: z.array(z.object({ old: z.string().min(1), new: z.string(), all: z.boolean().optional() })).max(50).optional(),
        delete: z.boolean().optional(),
        rename_to: z.string().max(300).optional(),
        executable: z.boolean().optional(),
      })).min(1).max(40),
      check: z.boolean().optional().describe("true = after committing also run typecheck+build+test and return the result (saves a call)"),
    },
  }, async ({ message, branch, create_branch_from, changes, check }) => {
    try {
      const b = shortBranch(branch || WORK_BRANCH);
      assertWritable(b, defRef(env));
      let parent: string;
      try {
        parent = await headSha(env, b);
      } catch (error) {
        if (!create_branch_from) throw error;
        parent = await resolveSha(env, create_branch_from);
        await ghJson(env, "/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/heads/${b}`, sha: parent }) });
      }
      const baseTree = (await ghJson<{ tree: { sha: string } }>(env, `/git/commits/${parent}`)).tree.sha;
      let shaOf: Map<string, string> | null = null;
      const blobSha = async (p: string) => {
        if (!shaOf) {
          const t = await ghJson<{ tree: Array<{ path: string; sha: string; type: string }> }>(env, `/git/trees/${baseTree}?recursive=1`);
          shaOf = new Map(t.tree.filter((x) => x.type === "blob").map((x) => [x.path, x.sha]));
        }
        const s = shaOf.get(p);
        if (!s) throw new Error(`${p}: file not found on ${b}.`);
        return s;
      };
      const entries: Array<Record<string, unknown>> = [];
      const report: string[] = [];
      for (const c of changes as Change[]) {
        const path = c.path.replace(/^\/+/, "");
        const mode = c.executable ? "100755" : "100644";
        const kinds = [c.content !== undefined, c.base64 !== undefined, !!c.edits, !!c.delete, !!c.rename_to].filter(Boolean).length;
        if (kinds !== 1) throw new Error(`${path}: use exactly one of content, edits, base64, delete, rename_to.`);
        if (c.delete) {
          entries.push({ path, mode: "100644", type: "blob", sha: null });
          report.push(`D ${path}`);
        } else if (c.rename_to) {
          const to = c.rename_to.replace(/^\/+/, "");
          entries.push({ path: to, mode, type: "blob", sha: await blobSha(path) }, { path, mode: "100644", type: "blob", sha: null });
          report.push(`R ${path} -> ${to}`);
        } else if (c.base64 !== undefined) {
          const blob = await ghJson<{ sha: string }>(env, "/git/blobs", { method: "POST", body: JSON.stringify({ content: c.base64, encoding: "base64" }) });
          entries.push({ path, mode, type: "blob", sha: blob.sha });
          report.push(`B ${path}`);
        } else if (c.edits) {
          const before = await rawFile(env, path, parent);
          const after = applyEdits(path, before, c.edits);
          entries.push({ path, mode, type: "blob", content: after });
          report.push(`M ${path} (${c.edits.length} edit${c.edits.length > 1 ? "s" : ""}, ${before.split("\n").length}→${after.split("\n").length} lines)`);
        } else {
          entries.push({ path, mode, type: "blob", content: c.content });
          report.push(`W ${path} (${(c.content ?? "").split("\n").length} lines)`);
        }
      }
      const tree = await ghJson<{ sha: string }>(env, "/git/trees", { method: "POST", body: JSON.stringify({ base_tree: baseTree, tree: entries }) });
      if (tree.sha === baseTree) return ok(`No changes: files already match ${b}.`);
      const commit = await ghJson<{ sha: string; html_url: string }>(env, "/git/commits", {
        method: "POST", body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }),
      });
      try {
        await ghJson(env, `/git/refs/heads/${seg(b)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }) });
      } catch (error) {
        throw new Error(`Branch ${b} moved while committing; nothing changed. Retry. (${error instanceof Error ? error.message : error})`);
      }
      await onEvent?.(`commit ${commit.sha.slice(0, 7)} to ${b}: ${message.slice(0, 80)}`);
      let verdict = "";
      if (check && afterCommit) {
        try { verdict = `\n--- check ---\n${await afterCommit(b)}`; }
        catch (error) { verdict = `\n--- check could not run: ${error instanceof Error ? error.message : error}`; }
      }
      return ok(`Committed ${commit.sha.slice(0, 7)} to ${b}\n${report.join("\n")}${verdict}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("repo_git", {
    description:
      "Git operations. action: branches | create_branch(name, from) | delete_branch(name) | log(ref, path, n) | show(sha) | diff(base, head) | restore(to, branch: new commit making branch equal to an older commit) | merge(head into base).",
    inputSchema: {
      action: z.enum(["branches", "create_branch", "delete_branch", "log", "show", "diff", "restore", "merge"]),
      name: z.string().max(200).optional(),
      from: z.string().max(200).optional(),
      ref: z.string().max(200).optional(),
      path: z.string().max(300).optional(),
      n: z.number().int().min(1).max(50).default(10),
      sha: z.string().max(100).optional(),
      base: z.string().max(200).optional(),
      head: z.string().max(200).optional(),
      to: z.string().max(200).optional(),
      branch: z.string().max(200).optional(),
      patch: z.boolean().default(true).describe("Include patch text for show/diff"),
      max_patch_chars: z.number().int().min(0).max(50_000).default(12_000),
    },
  }, async (a) => {
    try {
      const main = defRef(env);
      switch (a.action) {
        case "branches": {
          const list = await ghJson<Array<{ name: string; commit: { sha: string } }>>(env, "/branches?per_page=100");
          return ok(list.map((x) => `${x.name} ${x.commit.sha.slice(0, 7)}${x.name === main ? " (default)" : ""}`).join("\n"));
        }
        case "create_branch": {
          if (!a.name) throw new Error("name is required.");
          const sha = await resolveSha(env, a.from || main);
          await ghJson(env, "/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/heads/${a.name}`, sha }) });
          return ok(`Created ${a.name} at ${sha.slice(0, 7)}`);
        }
        case "delete_branch": {
          if (!a.name) throw new Error("name is required.");
          if (a.name === main) throw new Error(`Refusing to delete the default branch ${main}.`);
          await gh(env, `/git/refs/heads/${seg(a.name)}`, { method: "DELETE" });
          return ok(`Deleted ${a.name}`);
        }
        case "log": {
          const q = new URLSearchParams({ sha: a.ref || main, per_page: String(a.n) });
          if (a.path) q.set("path", a.path);
          const list = await ghJson<Array<{ sha: string; commit: { message: string; author: { name: string; date: string } } }>>(env, `/commits?${q}`);
          return ok(list.map((c) => `${c.sha.slice(0, 7)} ${c.commit.author.date.slice(0, 16)} ${c.commit.author.name}: ${c.commit.message.split("\n")[0].slice(0, 120)}`).join("\n"));
        }
        case "show": {
          if (!a.sha) throw new Error("sha is required.");
          const c = await ghJson<{ sha: string; commit: { message: string }; files: Parameters<typeof patchSummary>[0] }>(env, `/commits/${encodeURIComponent(a.sha)}`);
          return ok(`${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}\n${patchSummary(c.files ?? [], a.max_patch_chars, a.patch)}`);
        }
        case "diff": {
          if (!a.base || !a.head) throw new Error("base and head are required.");
          const c = await ghJson<{ status: string; ahead_by: number; behind_by: number; files?: Parameters<typeof patchSummary>[0] }>(
            env, `/compare/${encodeURIComponent(a.base)}...${encodeURIComponent(a.head)}`);
          return ok(`${c.status}: ahead ${c.ahead_by}, behind ${c.behind_by}\n${patchSummary(c.files ?? [], a.max_patch_chars, a.patch)}`);
        }
        case "restore": {
          if (!a.to) throw new Error("to (commit sha) is required.");
          const b = shortBranch(a.branch || WORK_BRANCH);
          assertWritable(b, main);
          const parent = await headSha(env, b);
          const target = await ghJson<{ sha: string; tree: { sha: string } }>(env, `/git/commits/${await resolveSha(env, a.to)}`);
          const commit = await ghJson<{ sha: string }>(env, "/git/commits", {
            method: "POST",
            body: JSON.stringify({ message: `Restore ${b} to ${target.sha.slice(0, 7)}`, tree: target.tree.sha, parents: [parent] }),
          });
          await ghJson(env, `/git/refs/heads/${seg(b)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }) });
          return ok(`Restored ${b} to ${target.sha.slice(0, 7)} with new commit ${commit.sha.slice(0, 7)}`);
        }
        case "merge": {
          if (!a.head) throw new Error("head is required.");
          const base = shortBranch(a.base || WORK_BRANCH);
          assertWritable(base, main);
          const res = await gh(env, "/merges", {
            method: "POST",
            body: JSON.stringify({ base, head: a.head, commit_message: `Merge ${a.head} into ${base}` }),
          });
          if (res.status === 204) return ok("Nothing to merge (already up to date).");
          const m = (await res.json()) as { sha: string };
          return ok(`Merged ${a.head} into ${base}: ${m.sha.slice(0, 7)}`);
        }
      }
    } catch (e) { return fail(e); }
  });

  server.registerTool("run_command", {
    description:
      "Run a bash command on a fresh GitHub Actions Ubuntu runner with the repo checked out (e.g. \"npm ci && npm run typecheck\", \"npm install x\", tests, scripts). setup picks Node 22 and/or Python 3.12. Set commit_message to commit and push any file changes (e.g. package-lock.json). Returns job_id; then call command_result after ~30-90 s.",
    inputSchema: {
      command: z.string().min(1).max(8000),
      ref: z.string().max(200).optional().describe("Branch to check out. Default dev. Commits to main are refused."),
      setup: z.enum(["node", "python", "both", "none"]).default("node"),
      commit_message: z.string().max(300).optional(),
      timeout_minutes: z.number().int().min(1).max(60).default(15),
    },
  }, async ({ command, ref, setup, commit_message, timeout_minutes }) => {
    try {
      const target = shortBranch(ref || WORK_BRANCH);
      if (commit_message) assertWritable(target, defRef(env));
      const jobId = crypto.randomUUID().replaceAll("-", "");
      await gh(env, `/actions/workflows/${EXEC_WORKFLOW}/dispatches`, {
        method: "POST",
        body: JSON.stringify({
          ref: defRef(env),
          inputs: {
            job_id: jobId, command, ref: target, setup,
            commit_message: commit_message ?? "", timeout: String(timeout_minutes),
          },
        }),
      });
      await onEvent?.(`run_command ${jobId.slice(0, 8)}: ${command.split("\n")[0].slice(0, 100)}`);
      return ok(JSON.stringify({ job_id: jobId, status: "queued" }));
    } catch (e) { return fail(e); }
  });

  server.registerTool("command_result", {
    description: "Get the result of run_command: status, exit code and trimmed output (first 60 + last 200 lines). Poll every 30-60 s.",
    inputSchema: { job_id: z.string().regex(JOB_ID_RE) },
  }, async ({ job_id }) => {
    try {
      const run = await findExecRun(env, job_id);
      if (!run) return ok(JSON.stringify({ job_id, status: "queued" }));
      if (run.status !== "completed") return ok(JSON.stringify({ job_id, status: run.status, run_id: run.id }));
      const tag = `exec-${job_id}`;
      let release: { id: number; body?: string } | null = null;
      try { release = await ghJson(env, `/releases/tags/${encodeURIComponent(tag)}`); } catch { release = null; }
      if (!release) {
        return ok(`status: ${run.conclusion} (no output published)\n${await jobLogs(env, run.id, 60)}`);
      }
      const body = release.body ?? "";
      // Clean up: the release only carried the output.
      await gh(env, `/releases/${release.id}`, { method: "DELETE" }).catch(() => undefined);
      await gh(env, `/git/refs/tags/${encodeURIComponent(tag)}`, { method: "DELETE" }).catch(() => undefined);
      return ok(`status: ${run.conclusion}\n${body}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("actions", {
    description:
      "GitHub Actions. No run: list recent runs. With run (id or URL): failed job's error lines + last log lines. rerun:true re-runs failed jobs; cancel:true cancels.",
    inputSchema: {
      run: z.string().max(300).optional(),
      lines: z.number().int().min(5).max(400).default(60),
      rerun: z.boolean().default(false),
      cancel: z.boolean().default(false),
      n: z.number().int().min(1).max(30).default(10),
    },
  }, async ({ run, lines, rerun, cancel, n }) => {
    try {
      if (!run) {
        const data = await ghJson<{ workflow_runs: Run[] }>(env, `/actions/runs?per_page=${n}`);
        return ok(data.workflow_runs.map((r) =>
          `${r.id} ${r.created_at.slice(5, 16)} ${r.status}/${r.conclusion ?? "-"} ${r.name ?? ""}: ${(r.display_title ?? "").slice(0, 80)}`).join("\n"));
      }
      const id = Number(run.match(/(\d{6,})/)?.[1]);
      if (!id) throw new Error("run must be a run id or a workflow run URL.");
      if (cancel) { await gh(env, `/actions/runs/${id}/cancel`, { method: "POST" }); return ok(`Cancel requested for ${id}`); }
      if (rerun) { await gh(env, `/actions/runs/${id}/rerun-failed-jobs`, { method: "POST" }); return ok(`Re-run requested for ${id}`); }
      const r = await ghJson<Run>(env, `/actions/runs/${id}`);
      return ok(`${r.name}: ${r.status}/${r.conclusion ?? "-"} (${r.head_branch ?? ""})\n${await jobLogs(env, id, lines)}`);
    } catch (e) { return fail(e); }
  });
}
