# HANDOFF

## Flow

Phone (Claude) -> Cloudflare Worker `video-generator` -> GitHub Actions -> GitHub Release.

## Branches

- `dev`: all work happens here. CI runs on every push.
- `main`: live, auto-deploys to Cloudflare. The tools refuse to write to it; only `ship` merges into it, after the CI job passes.
- `claude-state`: saved project progress.
- `backup/pre-docuvideo`: archive of the old Puppeteer engine (render.mjs, mux.mjs, tts.py, template.html). Do not delete.

The lock is in the tools, not in GitHub itself: the repository owner can still edit `main` on the GitHub website.

## Videos

- `render_html` (HTML animation, edge-tts). English voices by default, Bangla optional. Templates are in `examples/`.
- Token-saving (engine-v2): `render_html` accepts `html_path` (+ optional in-memory `edits`) so HTML is never resent; save edits with `repo_commit` edits. `wait_render(job_id)` waits server-side up to 55 s (use instead of polling `check_render`). `make_image` has `preview:false` (url only). Optional helpers `FX.stagger` and `FX.bars` in `scripts/toolbox.js`. Custom HTML is still always allowed; helpers are optional.
- `make_video` (stock footage from Pixabay, Kokoro voice, Remotion).

## Secrets

- Cloudflare: `GH_TOKEN`, `MCP_API_KEY`
- GitHub Actions: `PIXABAY_API_KEY`

Setup details are in `SETUP.md`.
