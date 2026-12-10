# DocuVideo MCP

DocuVideo turns a compact JSON specification into a documentary-style MP4: stock footage (Pexels, optional Pixabay fallback), English voiceover (Kokoro), burned-in captions (Whisper.cpp with an estimated-timing fallback), animated overlays, Remotion scene renders, and FFmpeg assembly.

**Phone-only remote mode:** Claude Mobile → Cloudflare Worker (remote MCP gateway) → GitHub Actions (temporary Ubuntu render runner) → GitHub Release (MP4 download). The Cloudflare Worker does not render video. The original local stdio MCP server remains in the source tree. Kokoro model files are downloaded from the public Hugging Face Hub; no Hugging Face Space is used.

Start with [SETUP.md](SETUP.md). Current validation and known limitations are in [REPORT.md](REPORT.md); handoff notes are in [HANDOFF.md](HANDOFF.md).

## Remote MCP tools

| Tool | Purpose |
|---|---|
| `list_presets` | Return supported presets, aspect ratios and voices. |
| `make_video(spec)` | Validate the JSON spec and dispatch the GitHub Actions workflow. Returns a job ID immediately. |
| `check_render(job_id)` | Check the matching GitHub Actions run and return Release download links when ready. |

Remote job IDs are 32 lowercase hexadecimal characters. Poll `check_render` approximately every 30–60 seconds. Remote job state comes from GitHub Actions run history and GitHub Releases; Cloudflare does not need a database or Durable Object.

## Local stdio tools

The original local MCP server remains unchanged and still exposes `make_video`, `check_render`, `rerender_scenes`, `preview`, `search_footage`, `list_presets`, and `doctor` for a compatible computer. See the local section in [SETUP.md](SETUP.md).

## Project structure

- `.github/workflows/render-video.yml` — render job dispatched through the GitHub API.
- `cloudflare/worker.ts` — stateless Streamable HTTP MCP gateway.
- `wrangler.jsonc` — Cloudflare Worker entry point and GitHub repository settings.
- `scripts/run-workflow-job.mjs` — render one workflow input on the GitHub runner and report its MP4 path/duration.
- `src/` — existing local MCP server and video pipeline.
- `presets/` — bundled visual presets.
- `examples/sample-spec.json` — local sample JSON spec.

## Important privacy note

For a public repository, source code, workflow logs, Releases and generated MP4 files are public. Use a private repository for private videos, and monitor the monthly included GitHub Actions quota for your plan. Do not put API keys or other credentials in a video spec.

## Legacy workflow note

The previous `Render Reel` workflow has been disabled because it belongs to an older pipeline and is not used by DocuVideo MCP. The active render workflow is `DocuVideo GitHub Render` (`.github/workflows/render-video.yml`), dispatched by the Cloudflare MCP Worker.
