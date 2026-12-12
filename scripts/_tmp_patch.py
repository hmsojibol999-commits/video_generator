import pathlib, sys

def patch(path, pairs):
    p = pathlib.Path(path)
    t = p.read_text()
    for old, new in pairs:
        n = t.count(old)
        if n != 1:
            print(f"FAIL {path}: expected 1 match, found {n} for: {old[:70]!r}")
            sys.exit(1)
        t = t.replace(old, new)
    p.write_text(t)
    print("patched", path)

patch("cloudflare/dev-tools.ts", [
(r'''  }, async ({ ref, steps, wait_seconds }) => {
    try {
      const list = ["typecheck", "build", "test"].filter((s) => steps.includes(s as "typecheck") || (s === "build" && steps.includes("test")));
      const jobId = await startExec(env, checkScript(list), ref);
      const deadline = Date.now() + wait_seconds * 1000;
      while (Date.now() < deadline) {
        await sleep(5000);
        const text = await execResult(env, jobId);
        if (text !== null) return ok(text);
      }
      return ok(JSON.stringify({ job_id: jobId, status: "running", hint: "call command_result with this job_id in about 30 s" }));
    } catch (e) { return fail(e); }
  });
''', r'''  }, async ({ ref, steps, wait_seconds }) => {
    try { return ok(await runCheck(env, ref, steps, wait_seconds)); } catch (e) { return fail(e); }
  });
'''),
(r'''export function registerDevTools(server: McpServer, env: RepoEnv): void {''',
 r'''/** Typecheck/build/test on a branch. Shared by the check tool and repo_commit with check:true. */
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

export function registerDevTools(server: McpServer, env: RepoEnv): void {'''),
])

patch("cloudflare/repo-tools.ts", [
(r'''export function registerRepoTools(server: McpServer, env: RepoEnv, onEvent?: (text: string) => Promise<void>): void {''',
 r'''export function registerRepoTools(server: McpServer, env: RepoEnv, onEvent?: (text: string) => Promise<void>, afterCommit?: (branch: string) => Promise<string>): void {'''),
(r'''      })).min(1).max(40),
    },
  }, async ({ message, branch, create_branch_from, changes }) => {''',
 r'''      })).min(1).max(40),
      check: z.boolean().optional().describe("true = after committing also run typecheck+build+test and return the result (saves a call)"),
    },
  }, async ({ message, branch, create_branch_from, changes, check }) => {'''),
(r'''      return ok(`Committed ${commit.sha.slice(0, 7)} to ${b}\n${report.join("\n")}`);''',
 r'''      let verdict = "";
      if (check && afterCommit) {
        try { verdict = `\n--- check ---\n${await afterCommit(b)}`; }
        catch (error) { verdict = `\n--- check could not run: ${error instanceof Error ? error.message : error}`; }
      }
      return ok(`Committed ${commit.sha.slice(0, 7)} to ${b}\n${report.join("\n")}${verdict}`);'''),
])

patch("cloudflare/worker.ts", [
(r'''import { registerDevTools } from "./dev-tools.js";''', r'''import { registerDevTools, runCheck } from "./dev-tools.js";'''),
(r'''  registerRepoTools(server, env, (text) => autoLog(env, text));''',
 r'''  registerRepoTools(server, env, (text) => autoLog(env, text), (branch) => runCheck(env, branch, ["typecheck", "build", "test"], 90));'''),
(r'''      seconds: z.number().int().min(5).max(55).default(40),''', r'''      seconds: z.number().int().min(5).max(55).default(55),'''),
])

patch("package.json", [
(r'''dist/__tests__/guard.test.js"''', r'''dist/__tests__/guard.test.js dist/__tests__/budget.test.js"'''),
])
