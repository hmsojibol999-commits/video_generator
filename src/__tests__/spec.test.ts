import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadPresets } from "../presets.js";
import { validateSpec } from "../spec.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sample = JSON.parse(fs.readFileSync(path.join(root, "examples", "sample-spec.json"), "utf8"));
const presets = [...loadPresets(path.join(root, "presets")).keys()];
const clone = () => JSON.parse(JSON.stringify(sample));

test("the three bundled presets load", () => {
  assert.deepEqual(presets.sort(), ["documentary-dark", "minimal-light", "news-clean"]);
});

test("sample spec is valid (object and JSON string)", () => {
  assert.equal(validateSpec(sample, presets).ok, true);
  assert.equal(validateSpec(JSON.stringify(sample), presets).ok, true);
});

test("overlay defaults to none and music to null", () => {
  const s = clone();
  delete s.scenes[0].overlay;
  delete s.music;
  const r = validateSpec(s, presets);
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.spec.scenes[0].overlay.type, "none"); assert.equal(r.spec.music, null); }
});

const expectError = (s: unknown, part: RegExp) => {
  const r = validateSpec(s, presets);
  assert.equal(r.ok, false);
  if (!r.ok) { assert.match(r.error, part); assert.ok(r.error.length <= 400); }
};

test("rejects bad input with short, specific errors", () => {
  expectError("{not json", /not valid JSON/);
  expectError({ ...clone(), scenes: [] }, /scenes/);
  expectError({ ...clone(), preset: "neon" }, /unknown "neon"/);
  expectError({ ...clone(), aspect: "4:3" }, /aspect/);
  const dup = clone(); dup.scenes[1].id = "intro"; expectError(dup, /duplicate "intro"/);
  const chart = clone(); chart.scenes[1].overlay.data.values.pop(); expectError(chart, /same length/);
  const ov = clone(); ov.scenes[0].overlay = { type: "title", data: {} }; expectError(ov, /scenes\.0\.overlay\.data\.text/);
  const vol = clone(); vol.music.volume = 3; expectError(vol, /music\.volume/);
});

test("error list is capped even for very broken specs", () => {
  const r = validateSpec({ scenes: Array.from({ length: 50 }, () => ({})) }, presets);
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.error.split(";").length <= 5 && r.error.length <= 400);
});
