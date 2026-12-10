# Report — Pixabay-only footage provider

## Changed

- The footage provider now queries Pixabay's video API only.
- Removed the Pexels API function and configuration key.
- Removed the Pexels-required workflow validation step and Pexels environment values.
- Made `PIXABAY_API_KEY` the required GitHub Actions secret and local `.env` setting.
- Updated the setup script, doctor checks, setup documentation and generated footage credits.
- Changed the Wrangler Worker name to `video-generator` to match the Cloudflare application shown in the deployment logs.
- Added tests for Pixabay response conversion, rendition selection, portrait ordering and attribution.

## Pixabay API behavior

- Endpoint: `https://pixabay.com/api/videos/`
- Uses `key`, `q`, `per_page`, `safesearch=true`, and `video_type=film`.
- Caches search result JSON for 24 hours.
- Prefers the `medium` rendition to reduce unnecessary download size.
- Keeps the source page and contributor details in the generated credits.

## Test status

Tests and a live render have not yet been run in this environment. After applying in Termux, run:

```bash
npm install
npm run typecheck
npm run worker:check
npm test
```

Then push to `main` and run a 2-scene test through the Claude MCP connector. The actual Pixabay key and GitHub Actions secret can only be verified by the live workflow; do not share either secret in chat.

## HTML motion-graphics update

- Added `render_html` to the Cloudflare remote MCP Worker.
- The Worker validates HTML/data, commits `jobs/<job_id>/index.html` and `render.json` with the GitHub Contents API, and dispatches `render-video.yml` using `mode=html`.
- The existing `make_video` documentary path and `check_render` result lookup remain compatible.
- HTML frame capture uses `puppeteer-core` 26.1.0 and the Chrome already installed on the `ubuntu-24.04` runner, so local Termux and Cloudflare builds do not download a browser.
- Added FFmpeg output, timed `edge-tts` voiceover (default English voice `en-US-AriaNeural`; optional Bangla voices `bn-BD-NabanitaNeural` and `bn-BD-PradeepNeural`), timed sound effects from uploaded audio assets, and optional background music.
- Supports up to 8 HTTPS assets (images, audio, video, fonts, CSS/JS/data). The HTML page cannot request public internet resources while it renders.
- HTML input is limited to 500 KiB UTF-8; output settings: even dimensions from 256 to 1920, 24–60 FPS, up to 600 seconds and 60,000 frames.
- The Worker now accepts the documented `X-DocuVideo-Key` header as well as `x-api-key` and the query-key compatibility form.
- The Cloudflare GitHub token must have **Actions: Read and write** and **Contents: Read and write**. HTML and asset URLs are committed to Git history; private content needs a private repository.

## Latest validation status

Passed: JavaScript syntax checks, Python compile, workflow YAML parse, package JSON parse, FFmpeg voice/music mix with a local fake TTS module, FFmpeg sound-effect mux, and HTML render pipeline with a mocked Puppeteer page.

Not run: full TypeScript typecheck, project unit-test suite, Wrangler dry-run, real Puppeteer/Chrome frame capture, live Microsoft Edge TTS, Cloudflare deployment, or GitHub Actions end-to-end render. The npm registry returned `EAI_AGAIN` in the editing environment, and the local browser was blocked by the container's administrator policy. GitHub Actions on `ubuntu-24.04` is expected to use the installed Chrome; verify with the first real render before treating the integration as production-tested.
