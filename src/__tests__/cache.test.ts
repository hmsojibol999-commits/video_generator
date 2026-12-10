import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createCache, hashOf } from "../cache.js";
import { alignToScript, encodeWav, estimateWords, splitSentences } from "../text.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docuvideo-test-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("hash ignores key order and undefined fields, changes with content", () => {
  assert.equal(hashOf({ a: 1, b: [1, { c: 2, d: 3 }] }), hashOf({ b: [1, { d: 3, c: 2 }], a: 1, x: undefined }));
  assert.notEqual(hashOf("hello"), hashOf("hello!"));
});

test("file cache produces once, then hits", async () => {
  const c = createCache(tmp);
  let calls = 0;
  const target = c.path("tts", hashOf("line"), ".wav");
  const make = async (t: string) => { calls++; fs.writeFileSync(t, "data"); };
  assert.equal((await c.file(target, make)).hit, false);
  assert.equal((await c.file(target, make)).hit, true);
  assert.equal(calls, 1);
  assert.deepEqual(fs.readdirSync(path.dirname(target)), [path.basename(target)]); // no temp files left
});

test("failed production leaves no cache entry", async () => {
  const c = createCache(tmp);
  const target = c.path("clips", "broken", ".mp4");
  await assert.rejects(c.file(target, async (t) => { fs.writeFileSync(t, "x"); throw new Error("boom"); }));
  assert.equal(fs.existsSync(target), false);
  await assert.rejects(c.file(target, async () => { /* writes nothing */ }), /no output/);
});

test("json cache respects max age", async () => {
  const c = createCache(tmp);
  const target = c.path("search", "q", ".json");
  let n = 0;
  assert.equal(await c.json(target, async () => ++n), 1);
  assert.equal(await c.json(target, async () => ++n, 60_000), 1);
  const old = new Date(Date.now() - 120_000);
  fs.utimesSync(target, old, old);
  assert.equal(await c.json(target, async () => ++n, 60_000), 2);
});

test("caption timing helpers stay ordered and inside the audio", () => {
  const text = "Brazil grows more than a third of it. Vietnam is second, at about seventeen percent.";
  const est = estimateWords(text, 5000);
  assert.equal(est.length, text.split(" ").length);
  est.forEach((w, i) => { assert.ok(w.endMs > w.startMs && w.endMs <= 5000); if (i) assert.ok(w.startMs >= est[i - 1].startMs); });
  const rec = [{ text: "Brazil", startMs: 100, endMs: 500 }, { text: "grows", startMs: 520, endMs: 800 }, { text: "more...", startMs: 820, endMs: 4800 }];
  const al = alignToScript(text, rec, 5000);
  assert.equal(al[0].text, "Brazil");
  assert.equal(al[0].startMs, 100);
  al.forEach((w, i) => { if (i) assert.ok(w.startMs >= al[i - 1].startMs); });
  assert.ok(al[al.length - 1].endMs <= 4800);
});

test("sentence splitting and WAV encoding", () => {
  assert.deepEqual(splitSentences("One. Two!  Three?"), ["One.", "Two!", "Three?"]);
  const long = Array.from({ length: 40 }, (_, i) => `part ${i},`).join(" ");
  assert.ok(splitSentences(long, 100).every((s) => s.length <= 100));
  const wav = encodeWav(new Float32Array(2400), 24000);
  assert.equal(wav.length, 44 + 4800);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
});
