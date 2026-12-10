# HANDOFF — DocuVideo MCP remote GitHub rendering

## Goal

Enable phone-only use through a Claude remote MCP connector while keeping the heavy video render on GitHub-hosted runners. Cloudflare Workers only handles MCP requests and GitHub API calls. No Workers Paid, Containers, R2, or Hugging Face Spaces are required.

## Repository workflow cleanup

- The repository also contained a legacy `.github/workflows/render.yml` workflow from the earlier Reel project. It automatically ran on pushes and called `scripts/render.mjs`, which imports `puppeteer`. That workflow caused the reported `ERR_MODULE_NOT_FOUND` error.
- This update disables that legacy push-triggered pipeline. It keeps a manual no-op entry with a clear notice so it cannot be mistaken for the DocuVideo pipeline.
- The active remote render workflow is `.github/workflows/render-video.yml`, dispatched by the Cloudflare Worker. It uses the existing Remotion setup and does not import the legacy `scripts/render.mjs`.
- No Puppeteer dependency was added to the DocuVideo package: that would add an unrelated browser download to the current render pipeline.

## Existing functionality preserved

- Original local stdio entry point: `src/index.ts`.
- Original local rendering pipeline: `src/pipeline.ts`, `src/render.ts`, `src/tts.ts`, `src/captions.ts`, `src/media.ts`.
- Original local tools remain in `src/tools.ts`.
- Remotion packages remain aligned at `4.0.300`; this update did not mix Remotion versions.

## New remote pieces

- `cloudflare/worker.ts`: MCP Streamable HTTP endpoint at `/mcp`, health check at `/healthz`, custom `X-DocuVideo-Key` authentication, GitHub workflow dispatch/status lookup, and Release asset lookup.
- `wrangler.jsonc`: Worker name `docuvideo-mcp`; currently configured for repository `hmsojibol999-commits/video_generator`, workflow `render-video.yml`, branch `main`.
- `.github/workflows/render-video.yml`: manual dispatch inputs `job_id` and `spec_json`; installs dependencies/FFmpeg/models/browser; renders with the existing `runPipeline`; uploads `video.mp4` and `credits.txt` to a unique GitHub Release.
- `scripts/run-workflow-job.mjs`: validates the incoming spec and runs the existing pipeline on the runner.
- Root npm scripts: `render:workflow`, `deploy:worker`, `dev:worker`, `worker:types`, `worker:check`.

## Required external configuration

### GitHub repository secrets

- `PEXELS_API_KEY` — required for stock footage.
- `PIXABAY_API_KEY` — optional fallback.

### Fine-grained GitHub token stored in Cloudflare as `GH_TOKEN`

- Resource owner: repository owner.
- Repository access: only the target repository.
- Actions: Read and write.
- Contents: Read-only.

### Cloudflare Worker secrets

- `GH_TOKEN` — the above GitHub token.
- `MCP_API_KEY` — a separate random key shared with Claude only as the `X-DocuVideo-Key` request header.

### Cloudflare Worker plain variables

- `GH_OWNER=hmsojibol999-commits`
- `GH_REPO=video_generator`
- `GH_WORKFLOW_FILE=render-video.yml`
- `GH_REF=main`

Change these if the project is pushed to a different repository or branch. Worker dashboard name must be `docuvideo-mcp`, matching `wrangler.jsonc`.

## Validation status for this handoff

- ZIP archive was extracted and its source inspected.
- New files and workflow structure were created.
- Official docs were checked for Claude remote custom connectors, MCP Streamable HTTP transport in Workers, GitHub workflow dispatch, GitHub Actions billing, current Wrangler, and Remotion Whisper setup API.
- Full `npm install`, TypeScript build, `npm test`, Wrangler dry-run, model setup, and real MP4 render were **not run** in the authoring container because `registry.npmjs.org` DNS lookup failed (`EAI_AGAIN`). This is an environment/network blocker, not a passing test.
- The remote GitHub Actions workflow is therefore a first-run integration candidate, not yet a proven end-to-end deployment. First test it with a 1–2 scene low-duration spec.

## Known limitations

- Remote Worker exposes `list_presets`, `make_video`, and `check_render` only.
- Remote `rerender_scenes`, `preview`, and local `search_footage` are not exposed yet.
- Render caches are not restored across separate workflow jobs except the configured model/browser cache paths; separate requests do not share a persistent render cache.
- Public repository Releases are public. Private Release links require an authenticated GitHub session and the monthly Actions quota applies.
- Workflow uses `npm install --include=dev --no-audit --no-fund` because the supplied source ZIP did not include a lockfile and the authoring environment could not reach npm to generate one. Add and commit a real `package-lock.json` after a successful install in Termux/Colab if deterministic installs are desired; then change the workflow to `npm ci` and configure npm caching.
- `npm run setup` is required on the runner. Its Whisper setup can fall back to estimated caption timing when Whisper installation fails; voice model and Remotion rendering still need to succeed.
- The included Remotion `4.0.300` package versions remain aligned. If the registry can no longer install them, update all four Remotion packages together and test the APIs before merging.

## First-run test checklist

1. Push the project root to the configured GitHub repository's `main` branch.
2. Add GitHub repository secret `PEXELS_API_KEY`.
3. Create a fine-grained token and store it in Cloudflare as `GH_TOKEN`.
4. Deploy the Worker and add `MCP_API_KEY`.
5. Connect Claude to `https://<worker>.workers.dev/mcp` with request header `X-DocuVideo-Key`.
6. Call `list_presets`.
7. Start a 2-scene, 10–20 second render and record the workflow run.
8. Check logs for package install, TTS, Whisper, browser install, FFmpeg, and Remotion.
9. Confirm the Release contains `video.mp4` and `credits.txt`; download the MP4 on Android and verify audio, captions and duration.
10. Only after that, test normal 60–90 second generation.
