# Technical report — DocuVideo remote rendering update

## Summary

Added a phone-first remote architecture:

`Claude remote connector → Cloudflare Worker MCP endpoint → GitHub Actions → GitHub Release MP4`

The Worker does request validation and GitHub API calls only. The existing pipeline performs voice synthesis, caption timing, footage downloads, Remotion rendering, FFmpeg assembly, and writes the final MP4 on the GitHub-hosted runner.

No Cloudflare Worker Paid plan, Workers Containers, R2, or Hugging Face Space is used by the implementation. The existing Kokoro runtime does download ONNX model files from the public Hugging Face Hub; this is a model-file dependency, not a hosted Space/Gradio/Docker deployment.

## Changes made

1. Added a stateless Streamable HTTP MCP gateway in `cloudflare/worker.ts`.
2. Added `wrangler.jsonc` for a Worker named `docuvideo-mcp`.
3. Added `.github/workflows/render-video.yml` for `workflow_dispatch` requests.
4. Added `scripts/run-workflow-job.mjs`, which invokes the existing `runPipeline` and writes the output video path, credits path, duration and byte size to GitHub Actions outputs.
5. The workflow creates a unique GitHub Release and uploads `video.mp4` plus `credits.txt`.
6. The Worker exposes `list_presets`, `make_video`, and `check_render`.
7. Preserved the original local stdio server and its full tool set.
8. Pinned the MCP SDK v1 dependency to `1.32.2` and added Wrangler `4.172.1`; Remotion dependencies remain consistently pinned to `4.0.300`.
9. Updated `README.md`, `SETUP.md`, `.env.example`, and added `HANDOFF.md`.

## Documentation checks

- Claude Help Center describes remote MCP custom connectors as available on Free, with Free users limited to one custom connector. Source: <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>.
- The official MCP TypeScript SDK v1.32.2 package provides the web-standard Streamable HTTP transport path used by Cloudflare Workers. Source: <https://www.npmjs.com/package/@modelcontextprotocol/sdk> and <https://github.com/modelcontextprotocol/typescript-sdk>.
- Cloudflare Workers documentation describes Git-connected Workers Builds and the default `npx wrangler deploy` deployment command. Source: <https://developers.cloudflare.com/workers/ci-cd/builds/>.
- Cloudflare Free Workers limits include 100,000 requests/day, 10 ms CPU/request, and 128 MB memory. This gateway performs only small request validation and GitHub API operations; it does not render video. Source: <https://developers.cloudflare.com/workers/platform/limits/>.
- GitHub documents standard GitHub-hosted runner usage as free for public repositories; private repositories consume their plan's included compute quota. Source: <https://docs.github.com/en/actions/concepts/billing-and-usage>.
- GitHub REST API supports `workflow_dispatch`; a fine-grained token needs Actions repository permission `write` for dispatch. The Worker also reads workflow runs and Release metadata, so setup requests Actions read/write and Contents read. Source: <https://docs.github.com/en/rest/actions/workflows>.
- Remotion Whisper installation docs show `installWhisperCpp`, `downloadWhisperModel`, `transcribe`, and `toCaptions`, which match the existing project code. Source: <https://www.remotion.dev/docs/install-whisper-cpp>.
- Current Wrangler docs recommend installing Wrangler locally in the project; current package version checked during this update was `4.172.1`. Source: <https://developers.cloudflare.com/workers/wrangler/install-and-update/> and <https://www.npmjs.com/package/wrangler>.

These checks verify documented API surfaces and configuration patterns. They do not prove that all third-party runtime dependencies will work on the first GitHub runner.

## Test status

**TESTS NOT RUN**

The authoring container could not resolve `registry.npmjs.org`; npm returned `EAI_AGAIN`. Therefore these tests were not completed:

- `npm install`
- `npm run typecheck`
- `npm run worker:check` (Wrangler dry-run)
- `npm test`
- `npm run setup` (Kokoro, Whisper.cpp and Remotion browser downloads)
- Actual GitHub-hosted Ubuntu render
- Claude connector handshake and real end-to-end download

The existing ZIP's earlier `REPORT.md` says its author had 11 unit tests passing in a separate offline sandbox, but the real dependency install and full Remotion/TTS/Whisper pipeline were not verified there either. This update does not claim those earlier tests were re-run.

## Operational notes

- Workflow Node runtime: Node.js 22.
- Runner: `ubuntu-24.04` GitHub-hosted standard runner.
- FFmpeg is installed through apt.
- Render concurrency is limited to 2 to reduce memory pressure.
- A 180-minute GitHub Actions timeout is configured; 10–20 minutes is not guaranteed.
- The workflow requires a GitHub repository secret `PEXELS_API_KEY`.
- GitHub fine-grained token stored only in Cloudflare Worker secret `GH_TOKEN`, scoped to the single repo with Actions read/write and Contents read.
- `MCP_API_KEY` is stored as a separate Cloudflare secret and sent through Claude's `X-DocuVideo-Key` request header.
- The Worker's repository values are in `wrangler.jsonc`; currently configured for `hmsojibol999-commits/video_generator` on `main`.
- Public repository Releases are public. Private repository video download requires GitHub authentication.

## Known remote-mode limitations

- Remote tools currently cover queue/status/release retrieval only. `rerender_scenes`, `preview`, and direct footage search remain local stdio capabilities.
- No persistent remote job database is used. The Worker finds a render by its unique workflow run display title and reads the Release by its job-specific tag.
- The original job spec is passed as a workflow input. Do not include secrets or private information in the spec, especially in a public repository.
- The Worker uses Cloudflare Free's 10 ms CPU/request limit. Normal small requests should be lightweight, but real-world MCP request overhead must be confirmed after deployment.
- Model/browser cache is configured, but it may be evicted by GitHub Actions cache retention. First render can take longer due to downloads.
- The workflow currently uses `npm install` because there is no lockfile in the uploaded ZIP and npm was unreachable here. A lockfile should be generated and committed after a successful install, then the workflow can be upgraded to `npm ci`.


## Follow-up fix — legacy Render Reel workflow

The first push triggered a separate legacy workflow named `Render Reel`. Its `scripts/render.mjs` imports `puppeteer`, but the DocuVideo `package.json` does not declare Puppeteer. The reported `ERR_MODULE_NOT_FOUND` therefore came from the old Reel workflow, not from `.github/workflows/render-video.yml` and not from the DocuVideo Remotion pipeline.

The old workflow also had a broad `push` trigger for `scripts/**` and `.github/**`, so normal DocuVideo updates started the unrelated pipeline. This update removes that automatic trigger by replacing the legacy workflow with a manual-only notice. The active `DocuVideo GitHub Render` workflow remains unchanged.

No end-to-end render has yet been verified. The next valid test must dispatch `.github/workflows/render-video.yml` with a valid 32-character lowercase hexadecimal `job_id` and a valid `spec_json`, normally through the Cloudflare Worker.
