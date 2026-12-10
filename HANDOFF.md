# HANDOFF — DocuVideo current project state

## User workflow

Android/Claude → Cloudflare Worker (`video-generator`) → GitHub Actions runner → GitHub Release MP4. Documentary jobs also publish credits.

## Provider change

- Removed Pexels from the footage pipeline and configuration.
- Pixabay is now the only stock-video provider.
- `PIXABAY_API_KEY` is the single footage credential.
- GitHub Actions reads it from repository secret `PIXABAY_API_KEY`.
- Local mode reads it from `.env`.
- Pixabay results are cached for 24 hours.
- The mapper prefers the `medium` video rendition, falls back to `small`, then `large` or `tiny`, and records the Pixabay source page and creator in `credits.txt`.
- `src/doctor.ts` checks Pixabay connectivity and reports a missing/rejected key.
- Added unit tests for Pixabay result mapping, portrait ordering, missing renditions and attribution metadata.

## Cloudflare / GitHub configuration

- Worker name in `wrangler.jsonc`: `video-generator` (matches the deployed Cloudflare application).
- Repository: `hmsojibol999-commits/video_generator`
- Workflow: `render-video.yml`
- Branch: `main`
- Cloudflare secrets: `GH_TOKEN`, `MCP_API_KEY`
- GitHub Actions repository secret: `PIXABAY_API_KEY`

The Pixabay key must not be placed in Cloudflare Worker secrets or checked into Git.

## Earlier Pixabay pipeline validation status

The original Pixabay changes still require the user's repository secrets for live API testing, Cloudflare deployment and end-to-end documentary rendering. Do not treat the health endpoint as proof of the GitHub or Pixabay integrations.

## First end-to-end check

1. Confirm repository secret `PIXABAY_API_KEY` exists.
2. Push patch to `main` and wait for Cloudflare Workers Build to complete.
3. Confirm `/healthz` returns `ok: true`.
4. Connect Claude to `/mcp` using `X-DocuVideo-Key`.
5. Call `list_presets`.
6. Render a 2-scene, 10–20 second test.
7. Confirm GitHub Actions succeeds and the Release contains `video.mp4` and `credits.txt`.
8. Verify narration, captions, footage and attribution in the downloaded MP4/credits file.


## HTML motion-graphics support added

- Added remote MCP tool `render_html`; it validates and uploads HTML plus render metadata to `jobs/<job_id>/` through GitHub Contents API, then dispatches the existing `render-video.yml` workflow in `html` mode.
- Kept `make_video` and `check_render` behavior compatible; `check_render` now describes both render paths.
- Added HTML frame capture using Puppeteer Core 26.1.0 and FFmpeg. HTML must expose numeric `window.DURATION` and deterministic `window.seek(t)`.
- Added optional timed Microsoft Neural voiceover via `edge-tts` 7.4.2 (English `en-US-AriaNeural` is the default; Bangla voices `bn-BD-NabanitaNeural` and `bn-BD-PradeepNeural` are optional), optional timed sound effects, background music, and up to 8 HTTPS assets.
- HTML page requests to public internet are blocked. Assets are downloaded before the browser starts and must be referenced with relative paths.
- HTML render limits: 500 KiB UTF-8, 256–1920 even dimensions, 24–60 FPS, maximum 600 seconds and 60,000 frames.
- Required Cloudflare `GH_TOKEN` permissions are now Actions read/write and Contents read/write.
- Privacy note: job HTML and render metadata are committed to the configured branch and remain in Git history; private content requires a private repository.
- Validation completed in this editing environment: JavaScript syntax check passed; Python bytecode compile passed; workflow YAML parsed; package.json parsed; FFmpeg video+audio mux test passed using a local fake Edge-TTS module; the HTML render script produced an MP4 with a mocked Puppeteer browser.
- Validation not completed: full `npm install`, TypeScript typecheck, unit test suite, Wrangler dry-run, actual Chromium/Puppeteer frame capture, live Edge TTS, Cloudflare deployment and actual GitHub Actions render. The npm registry was unreachable in this environment (`EAI_AGAIN`), and browser navigation was blocked by the container's administrator policy. These are not claimed as passed.
