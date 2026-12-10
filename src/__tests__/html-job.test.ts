
test("MCP input schema exposes a Zod object shape", () => {
  assert.ok(HtmlRenderRequestInputSchema.shape.html);
});
import assert from "node:assert/strict";
import test from "node:test";
import { HtmlRenderRequestInputSchema, validateHtmlRenderRequest } from "../html-job.js";

const minimalHtml = '<!doctype html><html><body><script>window.DURATION=2;window.seek=(t)=>{};</script></body></html>';

test("HTML render request applies safe defaults", () => {
  const result = validateHtmlRenderRequest({ html: minimalHtml });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.request.width, 1920);
  assert.equal(result.request.height, 1080);
  assert.equal(result.request.fps, 30);
  assert.equal(result.request.voice, "en-US-AriaNeural");
  assert.deepEqual(result.request.voiceover, []);
  assert.equal(result.request.music, "none");
});

test("HTML render request can explicitly select an optional Bangla voice", () => {
  const result = validateHtmlRenderRequest({ html: minimalHtml, voice: "bn-BD-NabanitaNeural" });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.request.voice, "bn-BD-NabanitaNeural");
});

test("HTML render request rejects non-HTTPS assets and unsafe filenames", () => {
  const badUrl = validateHtmlRenderRequest({
    html: minimalHtml,
    assets: [{ name: "photo.png", url: "http://example.com/photo.png" }],
  });
  assert.equal(badUrl.ok, false);

  const badName = validateHtmlRenderRequest({
    html: minimalHtml,
    assets: [{ name: "../photo.png", url: "https://example.com/photo.png" }],
  });
  assert.equal(badName.ok, false);
});

test("HTML render request accepts timed effects only when their audio asset is uploaded", () => {
  const valid = validateHtmlRenderRequest({
    html: minimalHtml,
    assets: [{ name: "click.mp3", url: "https://cdn.example.com/click.mp3" }],
    sound_effects: [{ start: 1.2, asset: "click.mp3", volume: 0.7 }],
  });
  assert.equal(valid.ok, true);

  const missing = validateHtmlRenderRequest({
    html: minimalHtml,
    sound_effects: [{ start: 1.2, asset: "missing.mp3" }],
  });
  assert.equal(missing.ok, false);
});

test("HTML render request rejects odd dimensions and oversized narration", () => {
  assert.equal(validateHtmlRenderRequest({ html: minimalHtml, width: 1081 }).ok, false);
  assert.equal(validateHtmlRenderRequest({
    html: minimalHtml,
    voiceover: [{ start: 0, text: "x".repeat(2001) }],
  }).ok, false);
});
