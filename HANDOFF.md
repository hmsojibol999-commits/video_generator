# HANDOFF — DocuVideo Pixabay-only update

## User workflow

Android/Claude → Cloudflare Worker (`video-generator`) → GitHub Actions runner → GitHub Release MP4 and credits.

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

## Validation status

The patch source was reviewed against the current GitHub files and official Pixabay API docs. TypeScript compilation, unit tests, Cloudflare deployment, Pixabay live API access, and an end-to-end MP4 render still need to be run after the patch is pushed. Do not treat the health endpoint as proof of the GitHub or Pixabay integrations.

## First end-to-end check

1. Confirm repository secret `PIXABAY_API_KEY` exists.
2. Push patch to `main` and wait for Cloudflare Workers Build to complete.
3. Confirm `/healthz` returns `ok: true`.
4. Connect Claude to `/mcp` using `X-DocuVideo-Key`.
5. Call `list_presets`.
6. Render a 2-scene, 10–20 second test.
7. Confirm GitHub Actions succeeds and the Release contains `video.mp4` and `credits.txt`.
8. Verify narration, captions, footage and attribution in the downloaded MP4/credits file.

## Repository tools (MCP 1.4.0)

`cloudflare/repo-tools.ts` adds GitHub tools to the Worker, registered from `buildServer()` in `cloudflare/worker.ts`:

- `repo_tree`, `repo_read` (line ranges, up to 10 files), `repo_search` (whole repo via one tarball download)
- `repo_commit` (many files in one commit: full content, find/replace edits, base64, delete, rename; nothing is committed if an edit does not match)
- `repo_git` (branches, create/delete branch, log, show, diff, restore, merge)
- `run_command` + `command_result` (bash on a GitHub runner via `.github/workflows/claude-exec.yml`; optional commit of resulting changes; output is a temporary pre-release `exec-<job_id>` that is deleted after it is read)
- `actions` (recent runs, failed-job error lines and log tail, re-run, cancel)

Required `GH_TOKEN` permissions on this repository: Contents read/write, Actions read/write, Workflows read/write (only needed to edit files in `.github/workflows`).
