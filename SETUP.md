# DocuVideo setup — Android + GitHub Actions

## Architecture

Claude Mobile calls the Cloudflare Worker MCP endpoint. The Worker starts or checks a GitHub Actions run. GitHub's temporary Ubuntu runner performs the video render and uploads `video.mp4` plus `credits.txt` to a GitHub Release. No video rendering happens inside Cloudflare.

Stock footage uses **Pixabay only**. Pexels is no longer used and no Pexels key is required.

## 1. GitHub repository secret

Open:

<https://github.com/hmsojibol999-commits/video_generator/settings/secrets/actions>

Choose **New repository secret**:

- Name: `PIXABAY_API_KEY`
- Value: your Pixabay API key

Get/manage the key from the official [Pixabay API page](https://pixabay.com/api/docs/).

Do not commit the key, put it in `wrangler.jsonc`, or paste it into Claude/chat.

## 2. Cloudflare Worker secrets

The deployed Worker name for this project is `video-generator`.

Open Cloudflare Dashboard → **Workers & Pages** → `video-generator` → **Settings** → **Variables and Secrets**.

Add these as **Secrets** (not plain text variables):

- `GH_TOKEN` — GitHub fine-grained token scoped to `hmsojibol999-commits/video_generator`, with **Actions: Read and write** and **Contents: Read-only**.
- `MCP_API_KEY` — a separate random request key used by Claude's MCP connector.

The Worker also needs these plain variables, already present in `wrangler.jsonc`:

- `GH_OWNER=hmsojibol999-commits`
- `GH_REPO=video_generator`
- `GH_WORKFLOW_FILE=render-video.yml`
- `GH_REF=main`

Do not use the Pixabay key as either Cloudflare secret. `PIXABAY_API_KEY` belongs in GitHub Actions repository secrets.

## 3. Deploy from GitHub

Cloudflare Workers Builds is connected to this repository. Pushing the update to `main` triggers a new build and deploy. The config now names the Worker `video-generator`, matching the deployed application name.

Expected endpoints:

- Health: `https://video-generator.hmsojibol999.workers.dev/healthz`
- MCP: `https://video-generator.hmsojibol999.workers.dev/mcp`

The health endpoint confirms the Worker is running; it does not validate the GitHub token or the Pixabay key.

## 4. Connect Claude

In Claude, open **Settings → Customize → Connectors → Add custom connector** (labels may vary):

- Name: `DocuVideo`
- MCP URL: `https://video-generator.hmsojibol999.workers.dev/mcp`
- Authentication: custom request header, if offered
- Header name: `X-DocuVideo-Key`
- Header value: the exact `MCP_API_KEY` stored in Cloudflare

Use `/mcp`, not `/healthz`. Never share the header value publicly.

## 5. First render test

First ask Claude to call `list_presets`. Then request a very small test, for example:

> Create a 10–20 second vertical video with 2 scenes about the history of tea in Bangladesh. Use documentary-dark, English narration, relevant Pixabay stock videos, and readable captions. Start the render and check its status every 60 seconds until you return the MP4 and credits links.

The Worker returns a job ID. GitHub Actions then installs dependencies, FFmpeg, voice/caption models and the Remotion browser, renders the MP4, and creates a Release. Check the **DocuVideo GitHub Render** workflow if it fails.

## 6. Android / Termux update workflow

After applying the Pixabay patch ZIP over the existing repository, run from the repository root (the folder containing `.git/`):

```bash
cd ~/projects/video_generator
npm install
npm run typecheck
npm run worker:check
npm test
```

If those commands pass:

```bash
git status --short
git add -A
git commit -m "Replace Pexels footage with Pixabay only"
git push origin main
```

Do not use `git push --force`. If Git reports that there is nothing to commit, inspect `git status` and confirm the patch was extracted into the repository root.

## Local `.env` (optional)

The local `.env.example` now contains only `PIXABAY_API_KEY`. Copy it to `.env` and add the key if using the local stdio mode. The phone-only remote rendering workflow uses the GitHub repository secret instead.

## Important Pixabay API rules

Pixabay documents a default limit of up to 100 requests per 60 seconds and asks API consumers to cache search responses for 24 hours. The code caches each search for 24 hours. Search is limited to the number of clips needed per scene; do not use it for bulk/systematic downloading. Read the [Pixabay API documentation](https://pixabay.com/api/docs/) and [license summary](https://pixabay.com/service/license-summary/) before commercial use.
