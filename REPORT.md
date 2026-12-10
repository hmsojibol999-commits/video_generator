# Final report

## What was built

A stdio MCP server (Node.js + TypeScript, official MCP SDK) with 7 tools: `make_video`, `check_render`, `rerender_scenes`, `preview`, `search_footage`, `list_presets` and `doctor`.

* **Pipeline per scene:** Kokoro voice → whisper.cpp word timing (aligned back to the script's exact words) → Pexels search with Pixabay fallback → download → FFmpeg trim/loop/crop to the voice length → Remotion scene render (slow zoom, grade, overlay, word-highlighted captions) → narration mux. Scenes are then joined, music is mixed in, and `credits.txt` is written.
* **Caching by content hash** for search results (24 h), downloads, normalized clips, TTS per narration, caption timing, the Remotion bundle and finished scenes. Re-running or patching a spec only redoes what changed; `rerender_scenes` forces the listed scenes.
* **Jobs** are stored as JSON on disk and run one at a time in a separate worker process. A global lock file means Desktop and Code instances never render at once, and interrupted jobs are re-queued on restart. Full logs go to `jobs/<id>/log.txt`; tool errors are kept under 300 characters.
* **Presets** are JSON data files (3 included). Spec validation uses zod and returns at most 5 issues in 400 characters.
* Every console write goes to stderr, so stdout stays clean for MCP.

## What was tested here

The sandbox had Node 22, FFmpeg 6.1, TypeScript and zod, but **no network**, so `npm install` was not possible.

* **Type-check and build:** zero errors for all server code, compiled with TypeScript using temporary stub type declarations for the 5 packages that could not be installed (MCP SDK, Remotion bundler/renderer/whisper, kokoro-js). The stubs are not shipped.
* **Unit tests:** 11/11 pass (spec validation, short errors, hashing, file/JSON cache hits, misses and failures, caption timing, sentence splitting, WAV encoding).
* **FFmpeg stages with synthetic media:** clip loop/crop to 1920×1080@30, narration mux, concat, music mix and contact sheet all work. A 2-scene test produced 7.25 s against an expected 7.10 s (h264 + AAC 48 kHz stereo); the extra ~0.07 s per scene is AAC padding. The cache hit for the clip took 0 ms.
* **Local file server:** Range requests return 206, and path traversal is blocked (403).
* **Queue and worker:** two queued jobs ran one after another in worker processes, failed cleanly (missing package) with short `error_summary` values and full logs, and the lock was released.
* **doctor:** ran and correctly reported missing packages and no network.

## What was NOT tested (do not assume these work until you run them)

* `npm install` and the real package versions.
* Kokoro TTS, whisper.cpp install/transcribe, and the Remotion bundle/render. The Remotion components (`src/remotion/*.tsx`) were **not type-checked** (no React/Remotion types offline), and their layout has not been seen rendered.
* Pexels and Pixabay requests and downloads.
* The MCP server over stdio in Claude Desktop or Claude Code.
* The end-to-end sample (`npm run sample`), on Windows or on Mac.

**First thing to run on your machine:** `npm install && npm run typecheck && npm test && npm run setup && npm run doctor && npm run sample`.

## APIs written from knowledge, not checked against current docs (no network)

* **MCP SDK:** `McpServer.registerTool(name, {description, inputSchema: zodShape}, handler)` and `StdioServerTransport`. This needs SDK ≥ 1.11 or so; the code pins `^1.17.0`.
* **Remotion 4:** `bundle({entryPoint, outDir})`, `selectComposition`, `renderMedia({muted, onProgress})`, `ensureBrowser`, `calculateMetadata`, `<OffthreadVideo>`. All Remotion packages are pinned to `4.0.300`. If npm says that version doesn't exist, set all four to the same current version (`npx remotion upgrade` does this).
* **@remotion/install-whisper-cpp:** `installWhisperCpp`, `downloadWhisperModel`, `transcribe({whisperCppVersion, tokenLevelTimestamps})`, `toCaptions`, with whisper.cpp 1.5.5 and the `base.en` model. If transcription fails, the job does not fail; it falls back to estimated timing and logs it.
* **kokoro-js 1.x:** `KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {dtype, device:"cpu"})`, `generate(text,{voice})` → `{audio, sampling_rate}`.
* **Pexels** `/videos/search` and **Pixabay** `/api/videos/` response fields.
* **Pixabay music:** Pixabay's public API has no music endpoint, as far as I know. Music therefore comes from a local `music/` folder instead of an API. This differs from the brief.

## Known limits

* English narration only, with no AI-generated clips; footage is stock only and clips loop when shorter than the scene.
* Rendering takes minutes (1080p, one job at a time). Scenes join with fades or cuts, not crossfades.
* Overlays are one per scene, charts take up to 8 bars or 24 points, and bullets up to 5 items.
* System fonts only (no web fonts are downloaded), so text looks slightly different on Windows and Mac.

## 3 most likely setup problems

1. **Claude Desktop can't find `node` or `ffmpeg`** (GUI apps don't share the terminal's PATH, especially on Mac). Fix: use full paths in the config and `FFMPEG_PATH`/`FFPROBE_PATH` in `.env`.
2. **whisper.cpp fails to build on Mac** without Xcode Command Line Tools. Fix: `xcode-select --install`. Videos still render, with estimated caption timing.
3. **A package version mismatch on first `npm install`** (the Remotion pin or onnxruntime on an unusual Node version). Fix: use Node 20/22 LTS and align all Remotion packages to one current version.
