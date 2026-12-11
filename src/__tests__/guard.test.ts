import assert from "node:assert/strict";
import test from "node:test";
import { assertWritable, ciPassed, CI_CHECK } from "../guard.js";

test("main is locked in every spelling", () => {
  for (const name of ["main", " main ", "heads/main", "refs/heads/main"]) {
    assert.throws(() => assertWritable(name, "main"), /locked/);
  }
});

test("other branches are writable", () => {
  assert.doesNotThrow(() => assertWritable("dev", "main"));
  assert.doesNotThrow(() => assertWritable("main-fix", "main"));
});

test("only a successful CI job allows ship", () => {
  const run = (name: string, conclusion: string) => ({ name, status: "completed", conclusion });
  assert.equal(ciPassed([run(CI_CHECK, "success")]), true);
  assert.equal(ciPassed([run("Run command", "success")]), false);
  assert.equal(ciPassed([run(CI_CHECK, "skipped")]), false);
  assert.equal(ciPassed([]), false);
});
