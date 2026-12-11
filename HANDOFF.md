# HANDOFF

## Flow

Phone (Claude) -> Cloudflare Worker `video-generator` -> GitHub Actions -> GitHub Release.

## Branches

- `dev`: all work happens here. CI runs on every push.
- `main`: live, auto-deploys to Cloudflare. The tools refuse to write to it; only `ship` merges into it, after the CI job passes.
- `claude-state`: saved project progress.

The lock is in the tools, not in GitHub itself: the repository owner can still edit `main` on the GitHub website.

## Videos

- `render_html` (HTML animation, edge-tts). English voices by default, Bangla optional. Templates are in `examples/`.
- `make_video` (stock footage from Pixabay, Kokoro voice, Remotion).

## Secrets

- Cloudflare: `GH_TOKEN`, `MCP_API_KEY`
- GitHub Actions: `PIXABAY_API_KEY`

Setup details are in `SETUP.md`.
